use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProviderError {
    #[error("erro de I/O no provedor {provider}: {source}")]
    Io {
        provider: String,
        #[source]
        source: std::io::Error,
    },

    #[error("erro ao analisar manifesto ({path}): {reason}")]
    Parse { path: String, reason: String },

    #[error("operação cancelada no provedor {provider}")]
    Cancelled { provider: String },

    #[error("erro de domínio: {0}")]
    Domain(#[from] nexus_domain::DomainError),
}
