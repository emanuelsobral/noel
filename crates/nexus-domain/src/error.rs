use thiserror::Error;

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("entrada inválida: {0}")]
    Validation(String),

    #[error("esquema URI não permitido: {0}")]
    DisallowedUriScheme(String),

    #[error("caminho inválido ou não autorizado: {0}")]
    InvalidPath(String),

    #[error("entidade não encontrada: {entity} ({id})")]
    NotFound { entity: &'static str, id: String },

    #[error("operação não suportada pelo provedor {provider}: {reason}")]
    UnsupportedOperation { provider: String, reason: String },

    #[error("conflito de integridade: {0}")]
    Conflict(String),
}
