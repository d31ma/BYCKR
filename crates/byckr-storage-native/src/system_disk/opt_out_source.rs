/// Which setting turned the system-disk opt-out on (ADR 0032 section 3.1).
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum OptOutSource {
    /// `--allow-system-disk` on the command line.
    Flag,
    /// `byckr.allowSystemDisk: true` in `application.json`.
    Config,
    /// `byckr.allowSystemDisk: true` in `application.test.json`, read only
    /// by a test build.
    TestProfile,
}

impl OptOutSource {
    /// The setting as a person would type it, for the stderr warning.
    #[must_use]
    pub const fn describe(self) -> &'static str {
        match self {
            Self::Flag => "--allow-system-disk",
            Self::Config => "byckr.allowSystemDisk",
            Self::TestProfile => "byckr.allowSystemDisk in application.test.json",
        }
    }
}
