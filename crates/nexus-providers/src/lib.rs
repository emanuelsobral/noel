pub mod error;
pub mod manual;
pub mod planned;
pub mod registry;
pub mod steam;
pub mod traits;

pub use error::ProviderError;
pub use manual::ManualProvider;
pub use registry::ProviderRegistry;
pub use steam::SteamProvider;
pub use traits::{DiscoveryContext, GameProvider, OperationOutcome};
