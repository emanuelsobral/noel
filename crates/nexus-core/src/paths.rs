use std::path::{Path, PathBuf};

use crate::CoreError;

/// Portable directory layout under `%LOCALAPPDATA%\NEXUS` (never hardcoded to a specific username).
#[derive(Debug, Clone)]
pub struct NexusPaths {
    pub root: PathBuf,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub cache_dir: PathBuf,
    pub covers_dir: PathBuf,
    pub banners_dir: PathBuf,
    pub logos_dir: PathBuf,
    pub icons_dir: PathBuf,
    pub backups_dir: PathBuf,
    pub logs_dir: PathBuf,
    pub settings_dir: PathBuf,
    pub exports_dir: PathBuf,
}

impl NexusPaths {
    pub fn resolve_default() -> Result<Self, CoreError> {
        let base = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var_os("USERPROFILE")
                    .map(|p| PathBuf::from(p).join("AppData").join("Local"))
            })
            .or_else(|| std::env::current_dir().ok())
            .ok_or_else(|| {
                CoreError::Io(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "não foi possível resolver LOCALAPPDATA",
                ))
            })?;

        Self::from_root(base.join("NEXUS"))
    }

    pub fn from_root(root: PathBuf) -> Result<Self, CoreError> {
        let data_dir = root.join("data");
        let db_path = data_dir.join("nexus.db");
        let cache_dir = root.join("cache");
        let covers_dir = cache_dir.join("covers");
        let banners_dir = cache_dir.join("banners");
        let logos_dir = cache_dir.join("logos");
        let icons_dir = cache_dir.join("icons");
        let backups_dir = root.join("backups");
        let logs_dir = root.join("logs");
        let settings_dir = root.join("settings");
        let exports_dir = root.join("exports");

        let paths = Self {
            root,
            data_dir,
            db_path,
            cache_dir,
            covers_dir,
            banners_dir,
            logos_dir,
            icons_dir,
            backups_dir,
            logs_dir,
            settings_dir,
            exports_dir,
        };
        paths.ensure_directories()?;
        Ok(paths)
    }

    pub fn ensure_directories(&self) -> Result<(), CoreError> {
        for dir in [
            &self.root,
            &self.data_dir,
            &self.cache_dir,
            &self.covers_dir,
            &self.banners_dir,
            &self.logos_dir,
            &self.icons_dir,
            &self.backups_dir,
            &self.logs_dir,
            &self.settings_dir,
            &self.exports_dir,
        ] {
            std::fs::create_dir_all(dir)?;
        }
        Ok(())
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }
}
