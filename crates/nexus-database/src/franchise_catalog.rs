use std::collections::{HashMap, HashSet};

use nexus_domain::{
    BacklogStatus, DomainError, FranchiseCatalogEntry, FranchiseMembershipAction, FranchiseShelf,
    GameCardSummary, GameKind, LibraryFilter, SaveFranchiseInput,
};
use sqlx::Row;
use uuid::Uuid;

use crate::franchises::{build_registered_shelves, resolve_release_year, shelf_relevance_score};
use crate::{DatabaseError, NexusDatabase};

fn name_key(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn empty_shelf(id: String, name: String) -> FranchiseShelf {
    FranchiseShelf {
        id,
        name,
        games_count: 0,
        installed_count: 0,
        completed_count: 0,
        total_playtime_seconds: 0,
        sub_series: Vec::new(),
        games: Vec::new(),
    }
}

fn recalculate(shelf: &mut FranchiseShelf) {
    shelf.games.sort_by(|a, b| {
        a.release_year
            .unwrap_or(i32::MAX)
            .cmp(&b.release_year.unwrap_or(i32::MAX))
            .then_with(|| a.sort_title.cmp(&b.sort_title))
            .then_with(|| a.id.cmp(&b.id))
    });
    let ids: HashSet<_> = shelf.games.iter().map(|g| g.id).collect();
    for sub in &mut shelf.sub_series {
        sub.games.retain(|g| ids.contains(&g.id));
    }
    shelf.sub_series.retain(|sub| !sub.games.is_empty());
    shelf.games_count = shelf.games.len();
    shelf.installed_count = shelf.games.iter().filter(|g| g.is_installed).count();
    shelf.completed_count = shelf
        .games
        .iter()
        .filter(|g| {
            matches!(
                g.backlog_status,
                BacklogStatus::Completed | BacklogStatus::Completed100
            )
        })
        .count();
    shelf.total_playtime_seconds = shelf.games.iter().map(|g| g.total_playtime_seconds).sum();
}

impl NexusDatabase {
    pub async fn get_franchise_catalog(&self) -> Result<Vec<FranchiseCatalogEntry>, DatabaseError> {
        let games = self.list_games(&LibraryFilter::default()).await?;
        self.franchise_catalog_for_games(&games).await
    }

    pub(crate) async fn franchise_catalog_for_games(
        &self,
        games: &[GameCardSummary],
    ) -> Result<Vec<FranchiseCatalogEntry>, DatabaseError> {
        let candidates = self.franchise_candidates(games).await?;
        let preferences =
            sqlx::query("SELECT id, name, is_custom, is_hidden FROM franchise_preferences")
                .fetch_all(self.pool())
                .await?;
        let cards: HashMap<_, _> = if preferences.is_empty() {
            HashMap::new()
        } else {
            candidates
                .iter()
                .filter(|c| c.card.game_kind != GameKind::Software)
                .map(|c| {
                    let mut card = c.card.clone();
                    card.release_year = resolve_release_year(c);
                    (card.id, card)
                })
                .collect()
        };
        let mut registered = HashSet::new();
        for row in &preferences {
            if !row.try_get::<bool, _>("is_custom")? {
                registered.insert(row.try_get::<String, _>("id")?);
            }
        }
        let mut entries: HashMap<String, FranchiseCatalogEntry> =
            build_registered_shelves(candidates, &registered)
                .into_iter()
                .map(|shelf| {
                    (
                        shelf.id.clone(),
                        FranchiseCatalogEntry {
                            shelf,
                            is_custom: false,
                            is_hidden: false,
                            has_overrides: false,
                            included_game_ids: Vec::new(),
                            excluded_games: Vec::new(),
                        },
                    )
                })
                .collect();

        for row in preferences {
            let id: String = row.try_get("id")?;
            let name: String = row.try_get("name")?;
            let custom: bool = row.try_get("is_custom")?;
            let hidden: bool = row.try_get("is_hidden")?;
            let entry = entries
                .entry(id.clone())
                .or_insert_with(|| FranchiseCatalogEntry {
                    shelf: empty_shelf(id, name),
                    is_custom: custom,
                    is_hidden: hidden,
                    has_overrides: false,
                    included_game_ids: Vec::new(),
                    excluded_games: Vec::new(),
                });
            entry.is_hidden = hidden;
        }
        let rows = sqlx::query("SELECT franchise_id, game_id, action FROM franchise_membership_overrides ORDER BY franchise_id, game_id")
            .fetch_all(self.pool()).await?;
        for row in rows {
            let id: String = row.try_get("franchise_id")?;
            let game_id = Uuid::parse_str(&row.try_get::<String, _>("game_id")?)?;
            let action: String = row.try_get("action")?;
            if let Some(entry) = entries.get_mut(&id) {
                entry.has_overrides = true;
                if action == "include" {
                    entry.included_game_ids.push(game_id);
                    if let Some(card) = cards.get(&game_id)
                        && !entry.shelf.games.iter().any(|g| g.id == game_id)
                    {
                        entry.shelf.games.push(card.clone());
                    }
                } else {
                    entry.shelf.games.retain(|g| g.id != game_id);
                    if let Some(card) = cards.get(&game_id) {
                        entry.excluded_games.push(card.clone());
                    }
                }
            }
        }
        let mut result: Vec<_> = entries.into_values().collect();
        for entry in &mut result {
            // Do not reorder untouched automatic shelves: keep the classifier's ordering.
            if entry.has_overrides || entry.is_custom {
                recalculate(&mut entry.shelf);
            }
        }
        result.sort_by(|a, b| {
            shelf_relevance_score(&b.shelf)
                .cmp(&shelf_relevance_score(&a.shelf))
                .then_with(|| b.shelf.games_count.cmp(&a.shelf.games_count))
                .then_with(|| a.shelf.name.cmp(&b.shelf.name))
        });
        Ok(result)
    }

    pub async fn save_franchise(&self, input: SaveFranchiseInput) -> Result<String, DatabaseError> {
        if input.edits.len() > 5000 {
            return Err(
                DomainError::Validation("Limite de 5.000 alterações por operação.".into()).into(),
            );
        }
        let catalog = self.get_franchise_catalog().await?;
        let (id, name, custom) = if let Some(id) = &input.id {
            let entry = catalog
                .iter()
                .find(|entry| &entry.shelf.id == id)
                .ok_or_else(|| DatabaseError::NotFound {
                    entity: "franquia",
                    id: id.clone(),
                })?;
            (id.clone(), entry.shelf.name.clone(), entry.is_custom)
        } else {
            let name = input.name.as_deref().unwrap_or_default().trim();
            if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
                return Err(DomainError::Validation(
                    "Informe um nome de franquia de 1 a 80 caracteres.".into(),
                )
                .into());
            }
            if catalog
                .iter()
                .any(|f| name_key(&f.shelf.name) == name_key(name))
            {
                return Err(
                    DomainError::Conflict("Já existe uma franquia com esse nome.".into()).into(),
                );
            }
            (format!("custom:{}", Uuid::new_v4()), name.to_owned(), true)
        };
        if input.reset_automatic && custom {
            return Err(DomainError::Validation(
                "Franquias personalizadas não possuem classificação automática.".into(),
            )
            .into());
        }
        if input.reset_automatic && (!input.edits.is_empty() || input.is_hidden) {
            return Err(DomainError::Validation(
                "Restaure a classificação automática em uma operação separada.".into(),
            )
            .into());
        }
        let mut seen = HashSet::new();
        if input.edits.iter().any(|edit| !seen.insert(edit.game_id)) {
            return Err(
                DomainError::Validation("Alterações duplicadas para o mesmo jogo.".into()).into(),
            );
        }
        let mut tx = self.begin_write().await?;
        if input.reset_automatic {
            sqlx::query("DELETE FROM franchise_preferences WHERE id = ?1")
                .bind(&id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            return Ok(id);
        }
        // Explicit manual relationships are independent of installation/ownership changes.
        sqlx::query(
            "INSERT INTO franchise_preferences (id, name, name_key, is_custom, is_hidden)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(id) DO UPDATE SET is_hidden = excluded.is_hidden",
        )
        .bind(&id)
        .bind(&name)
        .bind(name_key(&name))
        .bind(custom)
        .bind(input.is_hidden)
        .execute(&mut *tx)
        .await?;
        for edit in input.edits {
            let game_id = edit.game_id.to_string();
            let exists: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM games WHERE id = ?1 AND game_kind != 'software')",
            )
            .bind(&game_id)
            .fetch_one(&mut *tx)
            .await?;
            if !exists {
                return Err(DatabaseError::NotFound {
                    entity: "jogo",
                    id: game_id,
                });
            }
            match edit.action {
                FranchiseMembershipAction::Automatic => {
                    sqlx::query("DELETE FROM franchise_membership_overrides WHERE franchise_id = ?1 AND game_id = ?2")
                        .bind(&id).bind(&game_id).execute(&mut *tx).await?;
                }
                action => {
                    let action = if action == FranchiseMembershipAction::Include {
                        "include"
                    } else {
                        "exclude"
                    };
                    sqlx::query("INSERT INTO franchise_membership_overrides(franchise_id, game_id, action)
                                 VALUES (?1, ?2, ?3) ON CONFLICT(franchise_id, game_id) DO UPDATE SET action = excluded.action")
                        .bind(&id).bind(&game_id).bind(action).execute(&mut *tx).await?;
                }
            }
        }
        tx.commit().await?;
        Ok(id)
    }
}
