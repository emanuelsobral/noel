use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("erro de domínio: {0}")]
    Domain(#[from] nexus_domain::DomainError),

    #[error("erro de banco de dados: {0}")]
    Database(#[from] nexus_database::DatabaseError),

    #[error("erro de provedor: {0}")]
    Provider(#[from] nexus_providers::ProviderError),

    #[error("erro de I/O: {0}")]
    Io(#[from] std::io::Error),

    #[error("erro de serialização: {0}")]
    Json(#[from] serde_json::Error),

    #[error("falha ao iniciar jogo: {0}")]
    Launch(String),

    #[error("erro de arte/SteamGridDB: {0}")]
    Artwork(String),

    #[error("erro no cofre de credenciais do Windows: {0}")]
    Credentials(String),

    #[error("erro de configuração/integração: {0}")]
    Config(String),
}
