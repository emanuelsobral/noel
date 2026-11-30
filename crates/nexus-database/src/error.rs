use thiserror::Error;

#[derive(Debug, Error)]
pub enum DatabaseError {
    #[error("erro SQLite/SQLx: {0}")]
    Sqlx(#[from] sqlx::Error),

    #[error("erro de migration: {0}")]
    Migration(#[from] sqlx::migrate::MigrateError),

    #[error("erro de serialização JSON: {0}")]
    Json(#[from] serde_json::Error),

    #[error("erro de I/O ao preparar diretório do banco: {0}")]
    Io(#[from] std::io::Error),

    #[error("UUID inválido armazenado no banco: {0}")]
    InvalidUuid(#[from] uuid::Error),

    #[error("registro não encontrado: {entity} ({id})")]
    NotFound { entity: &'static str, id: String },

    #[error("erro de domínio: {0}")]
    Domain(#[from] nexus_domain::DomainError),
}
