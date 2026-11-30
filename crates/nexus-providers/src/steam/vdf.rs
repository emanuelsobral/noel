use std::collections::BTreeMap;

use crate::ProviderError;

/// Recursive Valve KeyValues (VDF/ACF) AST node.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VdfValue {
    String(String),
    Object(BTreeMap<String, VdfValue>),
}

impl VdfValue {
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::String(s) => Some(s.as_str()),
            Self::Object(_) => None,
        }
    }

    pub fn as_object(&self) -> Option<&BTreeMap<String, VdfValue>> {
        match self {
            Self::Object(map) => Some(map),
            Self::String(_) => None,
        }
    }

    /// Case-insensitive key lookup inside an object node.
    pub fn get_ci(&self, key: &str) -> Option<&VdfValue> {
        let map = self.as_object()?;
        if let Some(exact) = map.get(key) {
            return Some(exact);
        }
        let target = key.to_ascii_lowercase();
        map.iter()
            .find(|(k, _)| k.to_ascii_lowercase() == target)
            .map(|(_, v)| v)
    }

    pub fn get_str_ci(&self, key: &str) -> Option<&str> {
        self.get_ci(key).and_then(VdfValue::as_str)
    }
}

/// Parses Valve VDF / ACF text into a structured object map.
/// Enforces a maximum recursion depth and byte size to prevent stack overflow or OOM.
pub fn parse_vdf(input: &str, source_path: &str) -> Result<VdfValue, ProviderError> {
    const MAX_VDF_BYTES: usize = 16 * 1024 * 1024;
    if input.len() > MAX_VDF_BYTES {
        return Err(ProviderError::Parse {
            path: source_path.to_string(),
            reason: "arquivo VDF/ACF excede limite máximo seguro de 16 MB".to_string(),
        });
    }

    let tokens = tokenize(input, source_path)?;
    let mut cursor = 0usize;
    let map = parse_object_body(&tokens, &mut cursor, 0, false, source_path)?;
    Ok(VdfValue::Object(map))
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    Atom(String),
    LBrace,
    RBrace,
}

fn tokenize(input: &str, source_path: &str) -> Result<Vec<Token>, ProviderError> {
    let mut tokens = Vec::new();
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut i = 0;

    // Strip UTF-8 BOM if present
    if len > 0 && chars[0] == '\u{FEFF}' {
        i = 1;
    }

    while i < len {
        let ch = chars[i];
        if ch.is_whitespace() {
            i += 1;
            continue;
        }
        // Line comments `//`
        if ch == '/' && i + 1 < len && chars[i + 1] == '/' {
            i += 2;
            while i < len && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if ch == '{' {
            tokens.push(Token::LBrace);
            i += 1;
            continue;
        }
        if ch == '}' {
            tokens.push(Token::RBrace);
            i += 1;
            continue;
        }
        if ch == '"' {
            i += 1;
            let mut s = String::new();
            let mut closed = false;
            while i < len {
                let c = chars[i];
                if c == '\\' && i + 1 < len {
                    let next = chars[i + 1];
                    match next {
                        '\\' => s.push('\\'),
                        '"' => s.push('"'),
                        'n' => s.push('\n'),
                        't' => s.push('\t'),
                        other => {
                            s.push('\\');
                            s.push(other);
                        }
                    }
                    i += 2;
                } else if c == '"' {
                    i += 1;
                    closed = true;
                    break;
                } else {
                    s.push(c);
                    i += 1;
                }
            }
            if !closed {
                return Err(ProviderError::Parse {
                    path: source_path.to_string(),
                    reason: "string com aspas não fechada no arquivo VDF/ACF".to_string(),
                });
            }
            tokens.push(Token::Atom(s));
            continue;
        }

        // Unquoted token
        let mut s = String::new();
        while i < len {
            let c = chars[i];
            if c.is_whitespace() || c == '{' || c == '}' || c == '"' {
                break;
            }
            s.push(c);
            i += 1;
        }
        if !s.is_empty() {
            tokens.push(Token::Atom(s));
        }
    }

    Ok(tokens)
}

fn parse_object_body(
    tokens: &[Token],
    cursor: &mut usize,
    depth: usize,
    expect_closing_brace: bool,
    source_path: &str,
) -> Result<BTreeMap<String, VdfValue>, ProviderError> {
    const MAX_DEPTH: usize = 32;
    if depth > MAX_DEPTH {
        return Err(ProviderError::Parse {
            path: source_path.to_string(),
            reason: "profundidade máxima de aninhamento VDF excedida".to_string(),
        });
    }

    let mut map = BTreeMap::new();

    while *cursor < tokens.len() {
        match &tokens[*cursor] {
            Token::RBrace => {
                if expect_closing_brace {
                    *cursor += 1;
                    return Ok(map);
                }
                return Err(ProviderError::Parse {
                    path: source_path.to_string(),
                    reason: "chave '}' inesperada no nível raiz".to_string(),
                });
            }
            Token::LBrace => {
                return Err(ProviderError::Parse {
                    path: source_path.to_string(),
                    reason: "chave '{' inesperada sem nome de propriedade".to_string(),
                });
            }
            Token::Atom(key) => {
                let key_owned = key.clone();
                *cursor += 1;
                if *cursor >= tokens.len() {
                    return Err(ProviderError::Parse {
                        path: source_path.to_string(),
                        reason: format!("valor ausente para a chave '{key_owned}'"),
                    });
                }
                match &tokens[*cursor] {
                    Token::Atom(val) => {
                        map.insert(key_owned, VdfValue::String(val.clone()));
                        *cursor += 1;
                    }
                    Token::LBrace => {
                        *cursor += 1;
                        let child =
                            parse_object_body(tokens, cursor, depth + 1, true, source_path)?;
                        map.insert(key_owned, VdfValue::Object(child));
                    }
                    Token::RBrace => {
                        return Err(ProviderError::Parse {
                            path: source_path.to_string(),
                            reason: format!("chave '}}' inesperada após '{key_owned}'"),
                        });
                    }
                }
            }
        }
    }

    if expect_closing_brace {
        return Err(ProviderError::Parse {
            path: source_path.to_string(),
            reason: "bloco VDF aberto sem '}' correspondente".to_string(),
        });
    }

    Ok(map)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_libraryfolders_vdf() -> Result<(), Box<dyn std::error::Error>> {
        let sample = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"H:\\Games\\Steam"
		"label"		""
		"totalsize"		"0"
		"apps"
		{
			"1030300"		"8203456123"
		}
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
		"totalsize"		"500104687616"
	}
}
"#;
        let parsed = parse_vdf(sample, "libraryfolders.vdf")?;
        let root = parsed
            .get_ci("libraryfolders")
            .and_then(VdfValue::as_object)
            .ok_or("missing libraryfolders")?;
        assert_eq!(
            root.get("0").and_then(|v| v.get_str_ci("path")),
            Some("H:\\Games\\Steam")
        );
        assert_eq!(
            root.get("1").and_then(|v| v.get_str_ci("path")),
            Some("D:\\SteamLibrary")
        );
        Ok(())
    }

    #[test]
    fn parses_appmanifest_acf() -> Result<(), Box<dyn std::error::Error>> {
        let sample = r#"
"AppState"
{
	"appid"		"1888930"
	"Universe"		"1"
	"name"		"The Last of Us™ Part I"
	"StateFlags"		"4"
	"installdir"		"The Last of Us Part I"
	"SizeOnDisk"		"84503425024"
	"LastPlayed"		"1764000000"
}
"#;
        let parsed = parse_vdf(sample, "appmanifest_1888930.acf")?;
        let app = parsed.get_ci("AppState").ok_or("missing AppState")?;
        assert_eq!(app.get_str_ci("appid"), Some("1888930"));
        assert_eq!(app.get_str_ci("name"), Some("The Last of Us™ Part I"));
        assert_eq!(app.get_str_ci("StateFlags"), Some("4"));
        Ok(())
    }

    #[test]
    fn rejects_unclosed_quote() {
        let broken = "\"AppState\" { \"name\" \"Broken }";
        assert!(parse_vdf(broken, "broken.acf").is_err());
    }
}
