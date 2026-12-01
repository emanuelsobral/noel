use std::path::{Component, Path, PathBuf};

use url::Url;

use crate::DomainError;

const ALLOWED_LAUNCHER_SCHEMES: &[&str] = &[
    "steam",
    "com.epicgames.launcher",
    "amazon-games",
    "uplay",
    "battlenet",
    "goggalaxy",
    "origin2",
    "rockstar",
    "ms-windows-store",
];

const ALLOWED_EXECUTABLE_EXTENSIONS: &[&str] = &["exe", "lnk"];
const ALLOWED_RECOMP_LAUNCH_EXTENSIONS: &[&str] = &["exe", "lnk", "bat", "cmd", "py", "pyw"];
const SHELL_METACHARS: &[char] = &['&', '|', ';', '`', '$', '>', '<', '^', '%'];

/// Validates a launcher protocol URI against the strict NEXUS allowlist.
pub fn validate_launcher_uri(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(DomainError::Validation("URI de lançamento vazia".into()));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URI contém caracteres de controle inválidos".into(),
        ));
    }

    let parsed =
        Url::parse(trimmed).map_err(|e| DomainError::Validation(format!("URI malformada: {e}")))?;
    let scheme = parsed.scheme();

    if !ALLOWED_LAUNCHER_SCHEMES.contains(&scheme) {
        return Err(DomainError::DisallowedUriScheme(scheme.to_string()));
    }

    Ok(trimmed.to_string())
}

/// Validates a Windows AppUserModelId (AUMID) of the form `<PackageFamilyName>!<AppId>`.
/// Rejects whitespace, quotes, path traversal, and any shell metacharacters.
pub fn validate_winrt_aumid(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err(DomainError::Validation(
            "AUMID WinRT inválido ou vazio".into(),
        ));
    }
    let Some((pfn, app_id)) = trimmed.split_once('!') else {
        return Err(DomainError::Validation(
            "AUMID WinRT deve estar no formato PackageFamilyName!AppId".into(),
        ));
    };
    let valid_part = |s: &str| {
        !s.is_empty()
            && !s.contains("..")
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    };
    if !valid_part(pfn) || !valid_part(app_id) || !pfn.contains('_') {
        return Err(DomainError::Validation(format!(
            "AUMID WinRT contém caracteres não permitidos: {trimmed}"
        )));
    }
    Ok(trimmed.to_string())
}

/// Validates an external web game or official page URL (`https://` only).
pub fn validate_external_https_url(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URL contém caracteres de controle inválidos".into(),
        ));
    }
    let parsed =
        Url::parse(trimmed).map_err(|e| DomainError::Validation(format!("URL malformada: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(DomainError::DisallowedUriScheme(
            parsed.scheme().to_string(),
        ));
    }
    Ok(parsed.to_string())
}

/// Rejects path traversal components (`..`) and null bytes in untrusted relative path segments.
pub fn validate_safe_relative_segment(segment: &str) -> Result<PathBuf, DomainError> {
    let trimmed = segment.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(DomainError::InvalidPath("segmento vazio ou nulo".into()));
    }

    let path = Path::new(trimmed);
    let mut clean = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(DomainError::InvalidPath(format!(
                    "segmento relativo inválido ou tentativa de traversal: {segment}"
                )));
            }
        }
    }

    if clean.as_os_str().is_empty() {
        return Err(DomainError::InvalidPath(
            "segmento relativo resultou vazio".into(),
        ));
    }

    Ok(clean)
}

/// Validates an executable path for Manual Provider or validated local execution.
pub fn validate_executable_path(raw: &str) -> Result<PathBuf, DomainError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(DomainError::InvalidPath(
            "caminho do executável vazio".into(),
        ));
    }

    let path = Path::new(trimmed);
    if !path.is_absolute() {
        return Err(DomainError::InvalidPath(
            "o caminho do executável deve ser absoluto".into(),
        ));
    }

    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(DomainError::InvalidPath(
            "caminho não pode conter segmentos '..'".into(),
        ));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    if !ALLOWED_EXECUTABLE_EXTENSIONS.contains(&ext.as_str()) {
        return Err(DomainError::InvalidPath(format!(
            "extensão não permitida para execução direta: .{ext}"
        )));
    }

    Ok(path.to_path_buf())
}

/// Validates a launch file path for Recomps / Native Ports, permitting `.exe`, `.lnk`,
/// `.bat`, `.cmd`, `.py`, and `.pyw` while strictly blocking path traversal and shell metacharacters.
pub fn validate_recomp_launch_path(raw: &str) -> Result<PathBuf, DomainError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::InvalidPath(
            "caminho do arquivo de inicialização vazio ou inválido".into(),
        ));
    }

    let path = Path::new(trimmed);
    if !path.is_absolute() {
        return Err(DomainError::InvalidPath(
            "o caminho do executável ou script deve ser absoluto".into(),
        ));
    }

    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(DomainError::InvalidPath(
            "caminho não pode conter segmentos '..'".into(),
        ));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    if !ALLOWED_RECOMP_LAUNCH_EXTENSIONS.contains(&ext.as_str()) {
        return Err(DomainError::InvalidPath(format!(
            "extensão não permitida para Recomp/Port (.exe, .bat, .cmd, .py, .pyw, .lnk): .{ext}"
        )));
    }

    if matches!(ext.as_str(), "bat" | "cmd" | "py" | "pyw")
        && trimmed.chars().any(|c| SHELL_METACHARS.contains(&c))
    {
        return Err(DomainError::InvalidPath(
            "caminho de script contém caracteres de shell não permitidos (&, |, ;, `, $, >, <, ^, %)"
                .into(),
        ));
    }

    Ok(path.to_path_buf())
}

/// Validates individual command-line arguments (never joined into a shell command string).
pub fn validate_launch_args(args: &[String]) -> Result<Vec<String>, DomainError> {
    let mut clean = Vec::with_capacity(args.len());
    for arg in args {
        if arg.contains('\0') || arg.contains('\r') || arg.contains('\n') {
            return Err(DomainError::Validation(
                "argumento contém caracteres de controle inválidos".into(),
            ));
        }
        let trimmed = arg.trim();
        if !trimmed.is_empty() {
            clean.push(trimmed.to_string());
        }
    }
    Ok(clean)
}

/// Validates arguments passed to `.bat` / `.cmd` scripts, rejecting shell metacharacters.
pub fn validate_script_safe_args(args: &[String]) -> Result<Vec<String>, DomainError> {
    let clean = validate_launch_args(args)?;
    for arg in &clean {
        if arg.chars().any(|c| SHELL_METACHARS.contains(&c)) {
            return Err(DomainError::Validation(
                "argumento de script contém caracteres de shell não permitidos (&, |, ;, `, $, >, <, ^, %)"
                    .into(),
            ));
        }
    }
    Ok(clean)
}

/// Extracts Windows drive root (e.g., `H:\`) from a path if present.
pub fn extract_volume_root(path: &str) -> Option<String> {
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let letter = (bytes[0] as char).to_ascii_uppercase();
        return Some(format!("{letter}:\\"));
    }
    None
}

/// Normalizes a Windows path for consistent deduplication comparisons.
pub fn normalize_windows_path(path: &str) -> String {
    path.trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

/// Validates an artwork download URL against SteamGridDB's HTTPS CDN hosts (SSRF protection).
pub fn validate_steamgriddb_asset_url(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URL de arte contém caracteres de controle inválidos".into(),
        ));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|e| DomainError::Validation(format!("URL de arte malformada: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(DomainError::DisallowedUriScheme(
            parsed.scheme().to_string(),
        ));
    }
    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let allowed = host == "steamgriddb.com"
        || host == "www.steamgriddb.com"
        || host.ends_with(".steamgriddb.com");
    if !allowed {
        return Err(DomainError::Validation(format!(
            "host remoto não autorizado para download de arte: {host}"
        )));
    }
    Ok(parsed.to_string())
}

/// Validates an official Amazon Games CDN artwork URL (`m.media-amazon.com` / `ssl-images-amazon.com`).
pub fn validate_amazon_artwork_url(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URL de arte Amazon contém caracteres de controle inválidos".into(),
        ));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|e| DomainError::Validation(format!("URL de arte Amazon malformada: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(DomainError::DisallowedUriScheme(
            parsed.scheme().to_string(),
        ));
    }
    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let allowed = host == "m.media-amazon.com"
        || host.ends_with(".media-amazon.com")
        || host.ends_with(".ssl-images-amazon.com");
    if !allowed {
        return Err(DomainError::Validation(format!(
            "host remoto não autorizado para arte Amazon: {host}"
        )));
    }
    Ok(parsed.to_string())
}

/// Validates an official Epic Games CDN artwork URL (`cdn1.epicgames.com`, `*.epicgames.com`, `*.unrealengine.com`).
pub fn validate_epic_artwork_url(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URL de arte Epic contém caracteres de controle inválidos".into(),
        ));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|e| DomainError::Validation(format!("URL de arte Epic malformada: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(DomainError::DisallowedUriScheme(
            parsed.scheme().to_string(),
        ));
    }
    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let allowed = host == "cdn1.epicgames.com"
        || host == "cdn2.unrealengine.com"
        || host.ends_with(".epicgames.com")
        || host.ends_with(".unrealengine.com");
    if !allowed {
        return Err(DomainError::Validation(format!(
            "host remoto não autorizado para arte Epic: {host}"
        )));
    }
    Ok(parsed.to_string())
}

/// Validates an official Ubisoft Connect CDN artwork URL (`ubistatic3-a.akamaihd.net`, `ubistatic-a.akamaihd.net`).
pub fn validate_ubisoft_artwork_url(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URL de arte Ubisoft contém caracteres de controle inválidos".into(),
        ));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|e| DomainError::Validation(format!("URL de arte Ubisoft malformada: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(DomainError::DisallowedUriScheme(
            parsed.scheme().to_string(),
        ));
    }
    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let allowed = matches!(
        host.as_str(),
        "ubistatic3-a.akamaihd.net" | "ubistatic2-a.akamaihd.net" | "ubistatic-a.akamaihd.net"
    );
    if !allowed {
        return Err(DomainError::Validation(format!(
            "host remoto não autorizado para arte Ubisoft: {host}"
        )));
    }
    Ok(parsed.to_string())
}

/// Validates an official Microsoft Store / Xbox CDN artwork URL (`store-images.s-microsoft.com`, `*.xboxlive.com`).
pub fn validate_xbox_artwork_url(raw: &str) -> Result<String, DomainError> {
    let trimmed = raw.trim();
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(DomainError::Validation(
            "URL de arte Xbox contém caracteres de controle inválidos".into(),
        ));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|e| DomainError::Validation(format!("URL de arte Xbox malformada: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(DomainError::DisallowedUriScheme(
            parsed.scheme().to_string(),
        ));
    }
    let host = parsed
        .host_str()
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let allowed = matches!(
        host.as_str(),
        "store-images.s-microsoft.com"
            | "images-eds-ssl.xboxlive.com"
            | "dlassets-ssl.xboxlive.com"
    );
    if !allowed {
        return Err(DomainError::Validation(format!(
            "host remoto não autorizado para arte Xbox: {host}"
        )));
    }
    Ok(parsed.to_string())
}

/// Maximum allowed size in bytes for downloaded or user-uploaded artwork (including animated WebM/APNG).
pub const MAX_ARTWORK_BYTES: usize = 100 * 1024 * 1024;

/// Validates image/animated artwork bytes by magic header and returns the safe canonical extension.
/// Supports static and animated formats: PNG/APNG, JPEG, WebP (static/animated), GIF, ICO, WebM.
pub fn detect_valid_image_extension(bytes: &[u8]) -> Result<&'static str, DomainError> {
    if bytes.is_empty() {
        return Err(DomainError::Validation("arquivo de imagem vazio".into()));
    }
    if bytes.len() > MAX_ARTWORK_BYTES {
        let mb = bytes.len() as f64 / (1024.0 * 1024.0);
        return Err(DomainError::Validation(format!(
            "arte ({mb:.1} MB) excede o limite máximo permitido de 100 MB"
        )));
    }

    // PNG / APNG: 89 50 4E 47 0D 0A 1A 0A
    if bytes.len() >= 8 && bytes[..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Ok("png");
    }
    // JPEG: FF D8 FF
    if bytes.len() >= 3 && bytes[..3] == [0xFF, 0xD8, 0xFF] {
        return Ok("jpg");
    }
    // WebP (static or animated): RIFF....WEBP
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok("webp");
    }
    // GIF: GIF87a or GIF89a
    if bytes.len() >= 6 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        return Ok("gif");
    }
    // ICO: 00 00 01 00
    if bytes.len() >= 4 && bytes[..4] == [0x00, 0x00, 0x01, 0x00] {
        return Ok("ico");
    }
    // WebM (EBML header): 1A 45 DF A3
    if bytes.len() >= 4 && bytes[..4] == [0x1A, 0x45, 0xDF, 0xA3] {
        return Ok("webm");
    }

    Err(DomainError::Validation(
        "formato de arte não suportado (use PNG/APNG, JPEG, WebP, GIF, ICO ou WebM)".into(),
    ))
}

/// Redacts sensitive secrets from log or diagnostic lines.
pub fn redact_sensitive_text(input: &str) -> String {
    const SENSITIVE_KEYS: &[&str] = &[
        "token",
        "authorization",
        "bearer",
        "cookie",
        "api_key",
        "apikey",
        "secret",
        "password",
    ];
    let lower = input.to_ascii_lowercase();
    if SENSITIVE_KEYS.iter().any(|k| lower.contains(k)) {
        "[REDACTED_SENSITIVE_CONTENT]".to_string()
    } else {
        input.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_steam_uri_and_blocks_dangerous_schemes() {
        assert!(validate_launcher_uri("steam://rungameid/105600").is_ok());
        assert!(validate_launcher_uri("com.epicgames.launcher://apps/test?action=launch").is_ok());
        assert!(validate_launcher_uri("file:///C:/Windows/System32/cmd.exe").is_err());
        assert!(validate_launcher_uri("javascript:alert(1)").is_err());
        assert!(validate_launcher_uri("steam://rungameid/105600\nmalicious").is_err());
    }

    #[test]
    fn blocks_path_traversal_segments() {
        assert!(validate_safe_relative_segment("Hollow Knight Silksong").is_ok());
        assert!(validate_safe_relative_segment("..\\..\\Windows\\System32").is_err());
        assert!(validate_safe_relative_segment("C:\\Windows\\cmd.exe").is_err());
    }

    #[test]
    fn validates_executable_extensions_and_paths() {
        assert!(validate_executable_path("H:\\Games\\Indie\\game.exe").is_ok());
        assert!(validate_executable_path("H:\\Games\\Indie\\game.bat").is_err());
        assert!(validate_executable_path("H:\\Games\\..\\Windows\\cmd.exe").is_err());
        assert!(validate_executable_path("relative\\game.exe").is_err());
    }

    #[test]
    fn validates_recomp_script_paths_and_blocks_shell_injection() {
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\game.exe").is_ok());
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\run.bat").is_ok());
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\launch.cmd").is_ok());
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\main.py").is_ok());
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\launcher.pyw").is_ok());
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\shortcut.lnk").is_ok());

        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\script.ps1").is_err());
        assert!(validate_recomp_launch_path("D:\\Recomps\\Port\\script.vbs").is_err());
        assert!(validate_recomp_launch_path("D:\\Recomps\\..\\evil.bat").is_err());
        assert!(validate_recomp_launch_path("D:\\Recomps\\a&calc.bat").is_err());
        assert!(validate_recomp_launch_path("D:\\Recomps\\a|whoami.py").is_err());
        assert!(validate_recomp_launch_path("relative\\run.py").is_err());

        assert!(validate_script_safe_args(&["--fullscreen".into(), "60".into()]).is_ok());
        assert!(validate_script_safe_args(&["--ok & calc.exe".into()]).is_err());
    }

    #[test]
    fn extracts_volume_root() {
        assert_eq!(
            extract_volume_root("h:/games/steam/steamapps"),
            Some("H:\\".to_string())
        );
        assert_eq!(extract_volume_root("\\\\server\\share"), None);
    }

    #[test]
    fn redacts_sensitive_text() {
        assert_eq!(
            redact_sensitive_text("Authorization: Bearer supersecret123"),
            "[REDACTED_SENSITIVE_CONTENT]"
        );
        assert_eq!(
            redact_sensitive_text("Steam library scanned"),
            "Steam library scanned"
        );
    }

    #[test]
    fn validates_steamgriddb_cdn_and_image_magic_bytes() {
        assert!(
            validate_steamgriddb_asset_url("https://cdn2.steamgriddb.com/grid/abc123.png").is_ok()
        );
        assert!(validate_steamgriddb_asset_url("http://cdn2.steamgriddb.com/a.png").is_err());
        assert!(validate_steamgriddb_asset_url("https://evil.example.com/a.png").is_err());

        assert_eq!(
            detect_valid_image_extension(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])
                .ok(),
            Some("png")
        );
        assert_eq!(
            detect_valid_image_extension(&[0xFF, 0xD8, 0xFF, 0xE0]).ok(),
            Some("jpg")
        );
        assert_eq!(
            detect_valid_image_extension(b"RIFF\x00\x00\x00\x00WEBPxxxx").ok(),
            Some("webp")
        );
        assert_eq!(
            detect_valid_image_extension(&[0x00, 0x00, 0x01, 0x00, 0x01, 0x00]).ok(),
            Some("ico")
        );
        assert_eq!(
            detect_valid_image_extension(b"GIF89a\x01\x00").ok(),
            Some("gif")
        );
        assert_eq!(
            detect_valid_image_extension(&[0x1A, 0x45, 0xDF, 0xA3, 0x01]).ok(),
            Some("webm")
        );
        assert!(detect_valid_image_extension(b"<svg>not allowed</svg>").is_err());
        assert!(
            validate_xbox_artwork_url(
                "https://store-images.s-microsoft.com/image/apps.16870.poster"
            )
            .is_ok()
        );
        assert!(
            validate_xbox_artwork_url("http://store-images.s-microsoft.com/image/apps.16870")
                .is_err()
        );
        assert!(validate_xbox_artwork_url("https://evil.example.com/xbox.png").is_err());
    }
}
