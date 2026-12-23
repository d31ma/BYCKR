use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// The folder BYCKR's tests create their roots in: `BYCKR_TEST_ROOT` when it
/// is set (the macOS test image on an external SSD, made by
/// `scripts/ci/test-image.sh run`), else the OS temporary folder.
pub struct TestFolder;

impl TestFolder {
    /// The environment variable that names the folder.
    pub const VARIABLE: &'static str = "BYCKR_TEST_ROOT";

    /// The folder to create test roots in.
    ///
    /// # Panics
    ///
    /// Panics when `BYCKR_TEST_ROOT` names something that is not a folder, so
    /// a test never falls back to the OS temporary folder by mistake.
    #[must_use]
    pub fn path() -> PathBuf {
        Self::existing(Self::configured().unwrap_or_else(std::env::temp_dir))
    }

    /// A path in the test folder that no other call gives:
    /// `<prefix>-<process id>-<call number>-<nanoseconds>`. The clock alone
    /// is not enough: macOS gives only microseconds, so two tests that start
    /// together would share one folder.
    #[must_use]
    pub fn unique(prefix: &str) -> PathBuf {
        Self::unique_in(&Self::path(), prefix)
    }

    /// [`Self::unique`] in `base` instead of the test folder, for tests that
    /// let an environment variable choose their folder.
    #[must_use]
    pub fn unique_in(base: &Path, prefix: &str) -> PathBuf {
        base.join(format!(
            "{prefix}-{}-{}-{}",
            std::process::id(),
            Self::next_number(),
            Self::nanoseconds()
        ))
    }

    fn next_number() -> usize {
        Self::counter().fetch_add(1, Ordering::SeqCst)
    }

    fn counter() -> &'static AtomicUsize {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        &COUNTER
    }

    fn nanoseconds() -> u128 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_nanos())
    }

    fn configured() -> Option<PathBuf> {
        std::env::var_os(Self::VARIABLE)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    }

    fn existing(folder: PathBuf) -> PathBuf {
        assert!(
            folder.is_dir(),
            "BYCKR test image not attached: {} names {}, which is not a folder; run tests through scripts/ci/test-image.sh run",
            Self::VARIABLE,
            folder.display()
        );
        folder
    }
}

#[cfg(test)]
mod tests {
    use super::TestFolder;

    #[test]
    fn two_unique_folders_in_the_same_instant_differ() {
        assert_ne!(TestFolder::unique("same"), TestFolder::unique("same"));
    }

    #[test]
    fn a_unique_folder_is_inside_the_test_folder() {
        assert_eq!(
            TestFolder::unique("inside").parent(),
            Some(TestFolder::path().as_path())
        );
    }

    #[test]
    fn two_unique_folders_in_one_base_differ() {
        let base = std::path::Path::new("/base");
        assert_ne!(
            TestFolder::unique_in(base, "same"),
            TestFolder::unique_in(base, "same")
        );
    }

    #[test]
    fn a_unique_folder_in_a_base_is_inside_that_base() {
        let base = std::path::Path::new("/base");
        assert_eq!(TestFolder::unique_in(base, "inside").parent(), Some(base));
    }

    #[test]
    fn the_folder_exists() {
        assert!(TestFolder::path().is_dir());
    }

    #[test]
    fn the_folder_is_the_variable_when_set() {
        let expected = std::env::var_os(TestFolder::VARIABLE)
            .filter(|value| !value.is_empty())
            .map_or_else(std::env::temp_dir, std::path::PathBuf::from);
        assert_eq!(TestFolder::path(), expected);
    }
}
