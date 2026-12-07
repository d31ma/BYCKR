use serde_json::Value;

use crate::{MachineError, SERVERLESS_QUEUE_OPERATIONS, store::StoreOperations};

/// The operations the browser engine (`wasm32-unknown-unknown`) leaves out to
/// stay within its size budget: the Store and transaction operations and the
/// queue operations. The native engine answers every one of them.
pub(crate) struct BrowserOperations;

impl BrowserOperations {
    const IN_BROWSER: bool = cfg!(all(target_arch = "wasm32", target_os = "unknown"));

    #[cfg_attr(
        not(all(target_arch = "wasm32", target_os = "unknown")),
        allow(dead_code)
    )]
    pub(crate) fn is_left_out(operation: &str) -> bool {
        Self::names_store_or_queue(operation)
    }

    #[cfg_attr(
        not(all(target_arch = "wasm32", target_os = "unknown")),
        allow(dead_code)
    )]
    pub(crate) fn refusal(operation: &str) -> MachineError {
        MachineError::new(
            "EUNSUPPORTEDOP",
            format!(
                "machine operation {operation} is not in the browser engine; the native engine runs it"
            ),
        )
    }

    pub(crate) fn has_queue() -> bool {
        !Self::IN_BROWSER
    }

    pub(crate) fn store_capability() -> Value {
        Self::store_capability_for(Self::IN_BROWSER)
    }

    #[cfg_attr(
        not(all(target_arch = "wasm32", target_os = "unknown")),
        allow(dead_code)
    )]
    fn names_store_or_queue(operation: &str) -> bool {
        StoreOperations::NAMES.contains(&operation)
            || StoreOperations::TRANSACTION_NAMES.contains(&operation)
            || SERVERLESS_QUEUE_OPERATIONS.contains(&operation)
    }

    fn store_capability_for(in_browser: bool) -> Value {
        if in_browser {
            return Value::Bool(false);
        }
        StoreOperations::capability()
    }
}
