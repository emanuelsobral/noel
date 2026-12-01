use std::path::Path;

use nexus_domain::normalize_dedup_title;

/// Parsed multi-disc identity extracted safely from a ROM filename stem.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedRomIdentity {
    /// Clean human-readable base game title (with disc tags & region/mod tags removed,
    /// while preserving sequel numbers such as `Spider-Man 2` or `Silent Hill 1`).
    pub display_title: String,
    /// Normalized base title used for grouping (never merges different sequels).
    pub base_title_key: String,
    /// Sorted normalized version/region/language/revision/mod tokens so incompatible builds
    /// (e.g. `(USA)` vs `(BR)` or `[Classic OST v1.4]` vs vanilla) are NEVER grouped together.
    pub version_signature: String,
    /// Optional disc number (`Some(1)` for `(Disc 1)`, `None` for single-disc games & sequels).
    pub disc_number: Option<i32>,
    /// Optional total disc count when explicitly present (e.g. `Disc 1 of 4`, `Disc 2/3`).
    pub disc_total: Option<i32>,
    /// Original human-friendly disc label (e.g. `"Disco 1"`, `"Disco 2 de 4"`).
    pub disc_label: Option<String>,
}

impl ParsedRomIdentity {
    /// Deterministic group key combining `system_code`, `emulator_id`, normalized base title,
    /// and version/region/language/mod signature.
    pub fn group_key(&self, system_code: &str, emulator_id: &str) -> String {
        format!(
            "{}|{}|{}|{}",
            system_code.trim().to_ascii_lowercase(),
            emulator_id.trim().to_ascii_lowercase(),
            self.base_title_key,
            self.version_signature
        )
    }
}

/// Parses a ROM file stem (without extension) into its base title, version signature,
/// and optional multi-disc indicator.
///
/// Examples:
/// - `Metal Gear Solid (Disco 1) (BR)` -> title `"Metal Gear Solid"`, version `"br"`, disc `Some(1)`
/// - `Metal Gear Solid - The Twin Snakes (Europe) (En,Fr,De,Es,It) (Disc 2)[Classic OST v1.4]`
///   -> title `"Metal Gear Solid - The Twin Snakes"`, version `"classic ost v1.4|en,fr,de,es,it|europe"`, disc `Some(2)`
/// - `Spider-Man 2 (USA)` -> title `"Spider-Man 2"`, version `"usa"`, disc `None`
pub fn parse_rom_identity(raw_stem: &str) -> ParsedRomIdentity {
    let mut base_chars = String::with_capacity(raw_stem.len());
    let mut version_tokens: Vec<String> = Vec::new();
    let mut disc_number: Option<i32> = None;
    let mut disc_total: Option<i32> = None;
    let mut disc_label: Option<String> = None;

    let chars: Vec<char> = raw_stem.chars().collect();
    let mut i = 0usize;

    while i < chars.len() {
        let ch = chars[i];
        if ch == '(' || ch == '[' {
            let close = if ch == '(' { ')' } else { ']' };
            let mut j = i + 1;
            let mut depth = 1usize;
            while j < chars.len() && depth > 0 {
                if chars[j] == ch {
                    depth += 1;
                } else if chars[j] == close {
                    depth -= 1;
                }
                j += 1;
            }
            if depth == 0 {
                let inner: String = chars[i + 1..j - 1].iter().collect();
                let trimmed_inner = inner.trim();
                if let Some((num, total)) = parse_disc_tag_strict(trimmed_inner) {
                    if disc_number.is_none() {
                        disc_number = Some(num);
                        disc_total = total;
                        disc_label = Some(format_disc_label(num, total));
                    }
                } else if !trimmed_inner.is_empty() {
                    let norm_tok = normalize_version_token(trimmed_inner);
                    if !norm_tok.is_empty() {
                        version_tokens.push(norm_tok);
                    }
                }
                i = j;
                continue;
            }
        }
        base_chars.push(if ch == '_' { ' ' } else { ch });
        i += 1;
    }

    let mut clean_base = collapse_whitespace(&base_chars);

    // Also detect trailing unbracketed disc suffixes like "Final Fantasy VII - Disc 2" or
    // "Resident Evil 2 CD 1 of 2" while NEVER touching plain sequel numbers ("Spider-Man 2").
    if disc_number.is_none()
        && let Some((stripped, num, total)) = strip_trailing_disc_suffix(&clean_base)
    {
        clean_base = stripped;
        disc_number = Some(num);
        disc_total = total;
        disc_label = Some(format_disc_label(num, total));
    }

    let display_title = if clean_base.is_empty() {
        raw_stem.trim().to_string()
    } else {
        clean_base
    };

    version_tokens.sort();
    version_tokens.dedup();
    let version_signature = version_tokens.join("|");
    let base_title_key = normalize_dedup_title(&display_title);

    ParsedRomIdentity {
        display_title,
        base_title_key,
        version_signature,
        disc_number,
        disc_total,
        disc_label,
    }
}

fn format_disc_label(num: i32, total: Option<i32>) -> String {
    match total {
        Some(t) if t >= num => format!("Disco {num} de {t}"),
        _ => format!("Disco {num}"),
    }
}

fn collapse_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_version_token(raw: &str) -> String {
    collapse_whitespace(&raw.replace('_', " ").to_ascii_lowercase())
}

/// Parses an entire bracket/paren tag strictly as a disc indicator.
/// Accepts:
/// - `Disc 1`, `Disk 1`, `Disco 1`, `CD 1`, `DVD 1`, `GD-ROM 1`
/// - `Disc1`, `CD2`, `Disco2`
/// - `Disc 1 of 4`, `Disco 2 de 4`, `Disc 1/4`, `CD 2/2`, `DVD 1 / 2`
///
/// Rejects arbitrary tags like `(USA)`, `(Rev 1)`, `(En,Fr)`, `[Classic OST v1.4]`.
fn parse_disc_tag_strict(tag: &str) -> Option<(i32, Option<i32>)> {
    let lower = collapse_whitespace(&tag.replace('_', " ").to_ascii_lowercase());
    let rest = strip_disc_keyword_prefix(&lower)?;
    parse_disc_numbers(rest.trim())
}

fn strip_disc_keyword_prefix(lower: &str) -> Option<&str> {
    const KEYWORDS: &[&str] = &["gd-rom", "disco", "disc", "disk", "dvd", "cd"];
    for kw in KEYWORDS {
        if let Some(after) = lower.strip_prefix(kw) {
            // Next char must be whitespace, digit, '-', ':', or '#'
            let first = after.chars().next()?;
            if first.is_ascii_digit()
                || first.is_whitespace()
                || matches!(first, '-' | ':' | '#' | '.')
            {
                return Some(after.trim_start_matches(|c: char| {
                    c.is_whitespace() || matches!(c, '-' | ':' | '#' | '.')
                }));
            }
        }
    }
    None
}

fn parse_disc_numbers(rest: &str) -> Option<(i32, Option<i32>)> {
    if rest.is_empty() {
        return None;
    }

    // Extract leading integer (1..=20)
    let digit_end = rest
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(rest.len());
    if digit_end == 0 {
        return None;
    }
    let num: i32 = rest[..digit_end].parse().ok()?;
    if !(1..=20).contains(&num) {
        return None;
    }

    let tail = rest[digit_end..].trim();
    if tail.is_empty() {
        return Some((num, None));
    }

    // Support "of 4", "de 4", "/ 4", "/4"
    let total_part = tail
        .strip_prefix('/')
        .or_else(|| tail.strip_prefix("of "))
        .or_else(|| tail.strip_prefix("de "))
        .map(str::trim)?;

    if !total_part.is_empty() && total_part.chars().all(|c| c.is_ascii_digit()) {
        let total: i32 = total_part.parse().ok()?;
        if (num..=20).contains(&total) {
            return Some((num, Some(total)));
        }
    }

    None
}

fn strip_trailing_disc_suffix(clean_base: &str) -> Option<(String, i32, Option<i32>)> {
    let lower = clean_base.to_ascii_lowercase();
    const SEPARATORS: &[&str] = &[" - ", " – ", " — ", ", ", " "];
    const KEYWORDS: &[&str] = &["gd-rom", "disco", "disc", "disk", "dvd", "cd"];

    for sep in SEPARATORS {
        for kw in KEYWORDS {
            let needle = format!("{sep}{kw}");
            if let Some(idx) = lower.rfind(&needle) {
                let candidate = clean_base[idx + sep.len()..].trim();
                if let Some((num, total)) = parse_disc_tag_strict(candidate) {
                    let prefix = clean_base[..idx]
                        .trim_end_matches(|c: char| {
                            c.is_whitespace() || matches!(c, '-' | '–' | '—' | ',')
                        })
                        .trim();
                    if !prefix.is_empty() {
                        return Some((prefix.to_string(), num, total));
                    }
                }
            }
        }
    }
    None
}

/// Returns true if the emulator natively supports `.m3u` multi-disc playlists.
pub fn emulator_supports_m3u(emulator_id: &str) -> bool {
    matches!(
        emulator_id.to_ascii_lowercase().as_str(),
        "duckstation" | "pcsx2" | "dolphin" | "retroarch"
    )
}

/// Computes the true disk footprint of a ROM entry. For `.cue` sheets, sums the `.cue`
/// file plus all referenced companion `.bin`/`.img` files in the same directory so PS1/Saturn
/// games report accurate sizes instead of `0 MB`.
pub fn compute_rom_entry_size(rom_path: &Path) -> Option<i64> {
    let base_size = std::fs::metadata(rom_path).ok()?.len();
    let is_cue = rom_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("cue"));
    if !is_cue {
        return i64::try_from(base_size).ok();
    }

    let parent = rom_path.parent()?;
    let Ok(content) = std::fs::read_to_string(rom_path) else {
        return i64::try_from(base_size).ok();
    };

    let mut total: u64 = base_size;
    let mut seen = std::collections::HashSet::new();
    for line in content.lines().take(256) {
        let trimmed = line.trim();
        let upper = trimmed.to_ascii_uppercase();
        if !upper.starts_with("FILE ") {
            continue;
        }
        let rest = &trimmed[5..].trim_start();
        let filename = if let Some(after_quote) = rest.strip_prefix('"') {
            after_quote.split('"').next()
        } else {
            rest.split_whitespace().next()
        };
        if let Some(fname) = filename
            && !fname.contains("..")
            && !fname.contains('\\')
            && !fname.contains('/')
            && seen.insert(fname.to_ascii_lowercase())
        {
            let companion = parent.join(fname);
            if let Ok(meta) = std::fs::metadata(&companion) {
                total = total.saturating_add(meta.len());
            }
        }
    }

    i64::try_from(total).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_metal_gear_solid_br_discs() {
        let d1 = parse_rom_identity("Metal Gear Solid (Disco 1) (BR)");
        let d2 = parse_rom_identity("Metal Gear Solid (Disco 2) (BR)");

        assert_eq!(d1.display_title, "Metal Gear Solid");
        assert_eq!(d1.disc_number, Some(1));
        assert_eq!(d2.disc_number, Some(2));
        assert_eq!(
            d1.group_key("ps1", "duckstation"),
            d2.group_key("ps1", "duckstation")
        );
    }

    #[test]
    fn groups_twin_snakes_europe_classic_ost_mod_discs() {
        let d1 = parse_rom_identity(
            "Metal Gear Solid - The Twin Snakes (Europe) (En,Fr,De,Es,It) (Disc 1)[Classic OST v1.4]",
        );
        let d2 = parse_rom_identity(
            "Metal Gear Solid - The Twin Snakes (Europe) (En,Fr,De,Es,It) (Disc 2)[Classic OST v1.4]",
        );

        assert_eq!(d1.display_title, "Metal Gear Solid - The Twin Snakes");
        assert_eq!(d1.disc_number, Some(1));
        assert_eq!(d2.disc_number, Some(2));
        assert_eq!(d1.group_key("gc", "dolphin"), d2.group_key("gc", "dolphin"));

        // Must NOT merge with vanilla or different region
        let vanilla = parse_rom_identity(
            "Metal Gear Solid - The Twin Snakes (Europe) (En,Fr,De,Es,It) (Disc 1)",
        );
        let usa = parse_rom_identity("Metal Gear Solid - The Twin Snakes (USA) (Disc 1)");
        assert_ne!(
            d1.group_key("gc", "dolphin"),
            vanilla.group_key("gc", "dolphin")
        );
        assert_ne!(
            d1.group_key("gc", "dolphin"),
            usa.group_key("gc", "dolphin")
        );
    }

    #[test]
    fn recognizes_all_disc_notations_and_totals() {
        let cases = [
            ("Final Fantasy VII (Disc 1 of 3)", Some(1), Some(3)),
            ("Final Fantasy IX (Disc 2/4)", Some(2), Some(4)),
            ("Chrono Cross (Disk 2)", Some(2), None),
            ("Resident Evil 2 (CD 1)", Some(1), None),
            ("Lost Odyssey (DVD 3 of 4)", Some(3), Some(4)),
            ("Parasite Eve - Disco 2 de 2", Some(2), Some(2)),
            ("Xenogears - CD 1/2", Some(1), Some(2)),
        ];
        for (input, exp_num, exp_total) in cases {
            let parsed = parse_rom_identity(input);
            assert_eq!(parsed.disc_number, exp_num, "failed on {input}");
            assert_eq!(parsed.disc_total, exp_total, "failed total on {input}");
        }
    }

    #[test]
    fn never_treats_sequel_numbers_as_disc_numbers() {
        for title in [
            "Spider-Man 2 (USA)",
            "Silent Hill 1 (USA)",
            "Resident Evil 2 (USA)",
            "Metal Gear Solid 2 (USA)",
            "Gran Turismo 4 (Europe) (Rev 1)",
            "Tekken 3 (USA)",
        ] {
            let parsed = parse_rom_identity(title);
            assert_eq!(parsed.disc_number, None, "false positive on {title}");
        }
    }

    #[test]
    fn keeps_incompatible_regions_and_revisions_separate() {
        let br = parse_rom_identity("Metal Gear Solid (Disco 1) (BR)");
        let usa = parse_rom_identity("Metal Gear Solid (Disc 1) (USA)");
        let rev1 = parse_rom_identity("Metal Gear Solid (Disc 1) (USA) (Rev 1)");

        assert_ne!(
            br.group_key("ps1", "duckstation"),
            usa.group_key("ps1", "duckstation")
        );
        assert_ne!(
            usa.group_key("ps1", "duckstation"),
            rev1.group_key("ps1", "duckstation")
        );
    }
}
