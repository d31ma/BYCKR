/// What a checkpoint holds while it runs, so that a writer waiting for the
/// collection's writer byte waits on instead of failing with `EBUSY`
/// (ADR 0016 section 7). Dropping it lets the checkpoint byte go.
#[derive(Debug, Default)]
pub(crate) struct CheckpointMark {
    #[cfg(not(target_family = "wasm"))]
    _byte: Option<crate::ByteLockGuard>,
}

impl CheckpointMark {
    /// A mark that holds nothing: the medium has no checkpoint byte, or
    /// the filesystem refused it.
    pub(crate) fn none() -> Self {
        Self::default()
    }

    /// A mark that holds `byte`, the collection's checkpoint byte.
    #[cfg(not(target_family = "wasm"))]
    pub(crate) fn holding(byte: Option<crate::ByteLockGuard>) -> Self {
        Self { _byte: byte }
    }
}
