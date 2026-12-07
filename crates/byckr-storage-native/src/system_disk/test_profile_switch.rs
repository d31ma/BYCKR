/// Whether a process that installed no root placement may open roots on
/// the system disk. A product build never may. A test build (the
/// `test-support` feature) follows `byckr.allowSystemDisk` in the
/// repository's `application.test.json` and `application.test.local.json`.
pub(crate) struct TestProfileSwitch;

impl TestProfileSwitch {
    #[cfg(feature = "test-support")]
    pub(crate) fn allows_system_disk() -> bool {
        static ALLOWED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *ALLOWED.get_or_init(|| byckr_test_support::TestProfile::load().allow_system_disk())
    }

    #[cfg(not(feature = "test-support"))]
    pub(crate) const fn allows_system_disk() -> bool {
        false
    }
}
