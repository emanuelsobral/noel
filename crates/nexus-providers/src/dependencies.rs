use std::collections::BTreeMap;
use std::path::Path;

/// A secondary launcher dependency detected for a concrete game installation on disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedLauncherDependency {
    pub required_provider_id: String,
    pub is_mandatory: bool,
    pub notes: String,
}

/// Inspects an installed game directory (read-only, bounded depth <= 2) for deterministic
/// secondary launcher markers (`ubisoft`, `rockstar`, `ea`) without creating duplicates.
pub fn detect_installation_dependencies(
    owner_provider_id: &str,
    install_dir: &Path,
) -> Vec<DetectedLauncherDependency> {
    if !install_dir.is_dir() {
        return Vec::new();
    }

    // Only cross-check storefront/manual installations against secondary publisher launchers
    if matches!(
        owner_provider_id,
        "hydra" | "gamewave" | "hytale" | "horizon"
    ) {
        return Vec::new();
    }

    let mut found: BTreeMap<&'static str, Vec<String>> = BTreeMap::new();

    // Direct known subpaths first (O(1) stat checks)
    if owner_provider_id != "ea"
        && install_dir
            .join("__Installer")
            .join("installerdata.xml")
            .is_file()
    {
        found
            .entry("ea")
            .or_default()
            .push("__Installer\\installerdata.xml".into());
    }
    if owner_provider_id != "ea"
        && (install_dir.join("Core").join("Activation64.dll").is_file()
            || install_dir.join("Core").join("Activation.dll").is_file())
    {
        found
            .entry("ea")
            .or_default()
            .push("Core\\Activation.dll".into());
    }
    if owner_provider_id != "rockstar" && install_dir.join("title.rgl").is_file() {
        found
            .entry("rockstar")
            .or_default()
            .push("title.rgl".into());
    }

    // Bounded shallow scan (root + 1 level deep, max 400 entries) for unambiguous redistributable/loader markers
    let mut stack: Vec<(std::path::PathBuf, u8)> = vec![(install_dir.to_path_buf(), 0)];
    let mut visited = 0usize;
    const MAX_ENTRIES: usize = 400;

    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > MAX_ENTRIES {
                break;
            }
            let path = entry.path();
            let Some(name_str) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            let lc = name_str.to_ascii_lowercase();

            if path.is_dir() {
                if depth < 1
                    && !matches!(
                        lc.as_str(),
                        "content" | "assets" | "data" | "movies" | "videos" | "audio" | "sound"
                    )
                {
                    stack.push((path, depth + 1));
                }
                continue;
            }

            if owner_provider_id != "ubisoft"
                && matches!(
                    lc.as_str(),
                    "uplay_r2_loader64.dll"
                        | "uplay_r2_loader.dll"
                        | "uplay_r1_loader64.dll"
                        | "uplay_r1_loader.dll"
                        | "upc_r2_loader64.dll"
                        | "upc_r1_loader64.dll"
                        | "upc_r1_loader.dll"
                        | "uplay_install.state"
                        | "uplayinstaller.exe"
                        | "ubisoftconnectinstaller.exe"
                )
            {
                push_unique(found.entry("ubisoft").or_default(), name_str);
            } else if owner_provider_id != "rockstar"
                && matches!(
                    lc.as_str(),
                    "title.rgl"
                        | "rockstar-games-launcher.exe"
                        | "social-club-setup.exe"
                        | "socialclub.dll"
                        | "socialclub64.dll"
                )
            {
                push_unique(found.entry("rockstar").or_default(), name_str);
            } else if owner_provider_id != "ea"
                && matches!(
                    lc.as_str(),
                    "eadesktopinstaller.exe"
                        | "eaappinstaller.exe"
                        | "easteamlauncher.exe"
                        | "link2ea.exe"
                        | "originthinsetup.exe"
                )
            {
                push_unique(found.entry("ea").or_default(), name_str);
            }
        }
        if visited > MAX_ENTRIES {
            break;
        }
    }

    found
        .into_iter()
        .map(|(provider_id, markers)| DetectedLauncherDependency {
            required_provider_id: provider_id.to_string(),
            is_mandatory: true,
            notes: format!("Detectado via arquivos locais: {}", markers.join(", ")),
        })
        .collect()
}

fn push_unique(vec: &mut Vec<String>, item: String) {
    if !vec.iter().any(|x| x.eq_ignore_ascii_case(&item)) {
        vec.push(item);
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn detects_ubisoft_rockstar_and_ea_cross_dependencies_without_false_positives()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;

        // 1. Steam game requiring Ubisoft Connect (modeled on real The Division 2)
        let div2 = tmp.path().join("Tom Clancy's The Division 2");
        std::fs::create_dir_all(&div2)?;
        std::fs::write(div2.join("TheDivision2.exe"), b"MZ")?;
        std::fs::write(div2.join("uplay_r2_loader64.dll"), b"MZ")?;
        let deps = detect_installation_dependencies("steam", &div2);
        assert_eq!(deps.len(), 1);
        assert_eq!(deps[0].required_provider_id, "ubisoft");

        // 2. Steam game requiring Rockstar Games Launcher (modeled on real GTA SA DE)
        let gta = tmp.path().join("GTA San Andreas - The Definitive Edition");
        std::fs::create_dir_all(gta.join("Redistributables"))?;
        std::fs::write(gta.join("title.rgl"), b"rgl")?;
        std::fs::write(
            gta.join("Redistributables")
                .join("Rockstar-Games-Launcher.exe"),
            b"MZ",
        )?;
        let deps = detect_installation_dependencies("steam", &gta);
        assert_eq!(deps.len(), 1);
        assert_eq!(deps[0].required_provider_id, "rockstar");

        // 3. Steam game requiring EA App
        let jedi = tmp.path().join("Jedi Fallen Order");
        std::fs::create_dir_all(jedi.join("__Installer"))?;
        std::fs::write(
            jedi.join("__Installer").join("installerdata.xml"),
            b"<xml/>",
        )?;
        let deps = detect_installation_dependencies("steam", &jedi);
        assert_eq!(deps.len(), 1);
        assert_eq!(deps[0].required_provider_id, "ea");

        // 4. Native Steam game has zero secondary dependencies
        let indie = tmp.path().join("Terraria");
        std::fs::create_dir_all(&indie)?;
        std::fs::write(indie.join("Terraria.exe"), b"MZ")?;
        std::fs::write(indie.join("installscript.vdf"), b"vdf")?;
        assert!(detect_installation_dependencies("steam", &indie).is_empty());

        // 5. Same-provider game never self-depends
        assert!(detect_installation_dependencies("ubisoft", &div2).is_empty());
        assert!(detect_installation_dependencies("rockstar", &gta).is_empty());
        assert!(detect_installation_dependencies("ea", &jedi).is_empty());
        Ok(())
    }
}
