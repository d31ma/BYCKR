use serde_json::Value;

use crate::byckr_status::ByckrStatus;
use crate::call_failure::CallFailure;

/// What one call produced, before it crosses the C boundary.
#[derive(Debug)]
pub(crate) enum CallOutcome {
    Done(Value),
    NotFound,
    Failed(CallFailure),
    Invalid(CallFailure),
    Closed,
    Panicked,
}

impl CallOutcome {
    const CLOSED: &'static str = "EROOTCLOSED";
    const PANICKED: &'static str = "EPANIC";

    pub(crate) fn from_result(result: Result<Value, CallFailure>) -> CallOutcome {
        match result {
            Ok(value) => CallOutcome::Done(value),
            Err(failure) => CallOutcome::failed(failure),
        }
    }

    /// A request BYCKR could not read is the caller's mistake
    /// (`BYCKR_INVALID_ARGUMENT`); anything else is BYCKR's answer.
    pub(crate) fn failed(failure: CallFailure) -> CallOutcome {
        if failure.is_bad_request() {
            return CallOutcome::Invalid(failure);
        }
        CallOutcome::Failed(failure)
    }

    pub(crate) fn status(&self) -> ByckrStatus {
        match self {
            CallOutcome::Done(_) => ByckrStatus::Ok,
            CallOutcome::NotFound => ByckrStatus::NotFound,
            CallOutcome::Failed(_) => ByckrStatus::Error,
            CallOutcome::Invalid(_) => ByckrStatus::InvalidArgument,
            CallOutcome::Closed => ByckrStatus::Closed,
            CallOutcome::Panicked => ByckrStatus::Panic,
        }
    }

    /// The output buffer's bytes: the result, the error, or nothing.
    pub(crate) fn into_bytes(self) -> Vec<u8> {
        match self {
            CallOutcome::Done(value) => value.to_string().into_bytes(),
            CallOutcome::NotFound => Vec::new(),
            CallOutcome::Failed(failure) | CallOutcome::Invalid(failure) => {
                failure.to_json().to_string().into_bytes()
            }
            CallOutcome::Closed => Self::message(Self::CLOSED, "the root handle is closed"),
            CallOutcome::Panicked => Self::message(
                Self::PANICKED,
                "BYCKR panicked; the root handle is dead: close it and open the root again",
            ),
        }
    }

    fn message(code: &str, message: &str) -> Vec<u8> {
        CallFailure::new(code, message)
            .to_json()
            .to_string()
            .into_bytes()
    }
}
