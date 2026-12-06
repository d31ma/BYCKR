use crate::{NativeStorageError, NativeStorageErrorCode};
use std::sync::{Mutex, OnceLock, PoisonError};
use std::time::Duration;

/// How often an owner proves it is alive, and how long a process that finds
/// another owner's record waits for that proof before it takes over
/// (ADR 0033 section 4).
///
/// The wait is measured on the waiting process's own clock, so no clock is
/// ever compared across machines.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct LeaseTiming {
    heartbeat: Duration,
    takeover: Duration,
}

impl LeaseTiming {
    const DEFAULT_HEARTBEAT: Duration = Duration::from_secs(5);
    const DEFAULT_TAKEOVER: Duration = Duration::from_secs(20);
    const SHORTEST_HEARTBEAT: Duration = Duration::from_millis(10);
    const LONGEST_TAKEOVER: Duration = Duration::from_hours(24);

    /// # Errors
    ///
    /// Refuses a heartbeat under 10 ms, a takeover time over one day, and a
    /// takeover time that is not longer than the heartbeat: an owner must
    /// be able to beat at least once before anyone may take over.
    pub fn new(heartbeat: Duration, takeover: Duration) -> Result<Self, NativeStorageError> {
        Self::require_heartbeat_floor(heartbeat)?;
        Self::require_takeover_ceiling(takeover)?;
        Self::require_takeover_after_heartbeat(heartbeat, takeover)?;
        Ok(Self {
            heartbeat,
            takeover,
        })
    }

    /// The timing with each value that is not given at its default of 5
    /// and 20 seconds, as `byckr.lease.heartbeatSeconds` and
    /// `byckr.lease.takeoverSeconds` set it.
    ///
    /// # Errors
    ///
    /// As [`LeaseTiming::new`].
    pub fn with_defaults(
        heartbeat: Option<Duration>,
        takeover: Option<Duration>,
    ) -> Result<Self, NativeStorageError> {
        Self::new(
            heartbeat.unwrap_or(Self::DEFAULT_HEARTBEAT),
            takeover.unwrap_or(Self::DEFAULT_TAKEOVER),
        )
    }

    /// Make this the timing of every root lease this process takes without
    /// an explicit timing.
    pub fn install(self) {
        *Self::slot().lock().unwrap_or_else(PoisonError::into_inner) = Some(self);
    }

    /// The installed timing, or the default when none is.
    #[must_use]
    pub fn current() -> Self {
        let installed = *Self::slot().lock().unwrap_or_else(PoisonError::into_inner);
        installed.unwrap_or_default()
    }

    fn slot() -> &'static Mutex<Option<Self>> {
        static SLOT: OnceLock<Mutex<Option<LeaseTiming>>> = OnceLock::new();
        SLOT.get_or_init(|| Mutex::new(None))
    }

    #[must_use]
    pub fn heartbeat(&self) -> Duration {
        self.heartbeat
    }

    #[must_use]
    pub fn takeover(&self) -> Duration {
        self.takeover
    }

    /// The longer of this process's takeover time and the one the owner
    /// recorded, so a process with a short setting never takes over from an
    /// owner that beats more slowly than that setting expects.
    pub(super) fn takeover_against(&self, recorded_millis: u64) -> Duration {
        self.takeover.max(Duration::from_millis(recorded_millis))
    }

    fn require_heartbeat_floor(heartbeat: Duration) -> Result<(), NativeStorageError> {
        if heartbeat < Self::SHORTEST_HEARTBEAT {
            return Err(Self::invalid("the lease heartbeat must be at least 10 ms"));
        }
        Ok(())
    }

    fn require_takeover_ceiling(takeover: Duration) -> Result<(), NativeStorageError> {
        if takeover > Self::LONGEST_TAKEOVER {
            return Err(Self::invalid(
                "the lease takeover time must be at most one day",
            ));
        }
        Ok(())
    }

    fn require_takeover_after_heartbeat(
        heartbeat: Duration,
        takeover: Duration,
    ) -> Result<(), NativeStorageError> {
        if takeover <= heartbeat {
            return Err(Self::invalid(
                "the lease takeover time must be longer than the heartbeat",
            ));
        }
        Ok(())
    }

    fn invalid(message: impl Into<String>) -> NativeStorageError {
        NativeStorageError::new(NativeStorageErrorCode::Unsupported, message)
    }
}

impl Default for LeaseTiming {
    fn default() -> Self {
        Self {
            heartbeat: Self::DEFAULT_HEARTBEAT,
            takeover: Self::DEFAULT_TAKEOVER,
        }
    }
}
