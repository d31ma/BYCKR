/// What the holder of a collection's writer byte holds while it syncs the
/// collection's log or runs a checkpoint, so that a writer waiting for the
/// writer byte waits on instead of failing with `EBUSY` (ADR 0016 section
/// 7). Dropping it lets the sync byte go.
#[derive(Debug, Default)]
pub(crate) struct SyncMark {
    #[cfg(not(target_family = "wasm"))]
    _byte: Option<crate::ByteLockGuard>,
}

impl SyncMark {
    /// A mark that holds nothing: the medium has no sync byte, or
    /// the filesystem refused it.
    pub(crate) fn none() -> Self {
        Self::default()
    }

    /// A mark that holds `byte`, the collection's sync byte.
    #[cfg(not(target_family = "wasm"))]
    pub(crate) fn holding(byte: Option<crate::ByteLockGuard>) -> Self {
        Self { _byte: byte }
    }
}
