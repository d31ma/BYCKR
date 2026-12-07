use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};

/// The test profile: `application.test.json` at the repository root, with
/// `application.test.local.json` over it. Tests read their switches here,
/// never from the environment.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TestProfile {
    settings: Value,
}

impl TestProfile {
    /// The committed test profile file.
    pub const BASE_FILE: &'static str = "application.test.json";
    /// The local file, not in git, whose keys win over the base file.
    pub const LOCAL_FILE: &'static str = "application.test.local.json";
    /// The command-line flag that turns the system-disk opt-out on.
    pub const ALLOW_FLAG: &'static str = "--allow-system-disk";

    /// The profile of this repository.
    ///
    /// # Panics
    ///
    /// As [`Self::load_from`].
    #[must_use]
    pub fn load() -> Self {
        Self::load_from(&Self::repository())
    }

    /// The profile in `folder`. A missing file counts as empty.
    ///
    /// # Panics
    ///
    /// Panics when a file exists but is not a JSON object.
    #[must_use]
    pub fn load_from(folder: &Path) -> Self {
        let base = Self::read(&folder.join(Self::BASE_FILE));
        let local = Self::read(&folder.join(Self::LOCAL_FILE));
        Self {
            settings: Self::merged(base, local),
        }
    }

    /// The repository root this crate was built from.
    #[must_use]
    pub fn repository() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
    }

    /// `byckr.allowSystemDisk`: tests may open roots on the system disk.
    #[must_use]
    pub fn allow_system_disk(&self) -> bool {
        self.switch(&["byckr", "allowSystemDisk"])
    }

    /// The flags a test passes to the `byckr` program it starts.
    #[must_use]
    pub fn program_flags(&self) -> Vec<&'static str> {
        self.allow_system_disk()
            .then_some(Self::ALLOW_FLAG)
            .into_iter()
            .collect()
    }

    /// The boolean at `path`; absent means false.
    #[must_use]
    pub fn switch(&self, path: &[&str]) -> bool {
        self.value(path).and_then(Value::as_bool).unwrap_or(false)
    }

    /// The whole number at `path`, if there is one.
    #[must_use]
    pub fn number(&self, path: &[&str]) -> Option<u64> {
        self.value(path).and_then(Value::as_u64)
    }

    fn value(&self, path: &[&str]) -> Option<&Value> {
        path.iter()
            .try_fold(&self.settings, |value, key| value.get(*key))
    }

    fn read(path: &Path) -> Value {
        let Ok(text) = fs::read_to_string(path) else {
            return Value::Object(Map::new());
        };
        let value: Value = serde_json::from_str(&text)
            .unwrap_or_else(|error| panic!("{} is not valid JSON: {error}", path.display()));
        assert!(
            value.is_object(),
            "{} must hold a JSON object",
            path.display()
        );
        value
    }

    fn merged(base: Value, local: Value) -> Value {
        match (base, local) {
            (Value::Object(base), Value::Object(local)) => Self::merged_objects(base, local),
            (_, local) => local,
        }
    }

    fn merged_objects(mut base: Map<String, Value>, local: Map<String, Value>) -> Value {
        for (key, value) in local {
            let merged = Self::merged(base.remove(&key).unwrap_or(Value::Null), value);
            base.insert(key, merged);
        }
        Value::Object(base)
    }
}

#[cfg(test)]
mod tests {
    use super::TestProfile;
    use serde_json::json;
    use std::fs;

    fn folder(files: &[(&str, serde_json::Value)]) -> std::path::PathBuf {
        let folder = crate::TestFolder::unique("byckr-test-profile");
        fs::create_dir_all(&folder).unwrap();
        for (name, body) in files {
            fs::write(folder.join(name), body.to_string()).unwrap();
        }
        folder
    }

    #[test]
    fn the_committed_profile_allows_the_system_disk() {
        assert!(TestProfile::load().allow_system_disk());
        assert_eq!(TestProfile::load().program_flags(), ["--allow-system-disk"]);
    }

    #[test]
    fn no_files_leave_the_system_disk_refused() {
        let folder = folder(&[]);
        let profile = TestProfile::load_from(&folder);
        assert!(!profile.allow_system_disk());
        assert!(profile.program_flags().is_empty());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn the_local_file_wins_key_by_key() {
        let folder = folder(&[
            (
                TestProfile::BASE_FILE,
                json!({"byckr": {"allowSystemDisk": true}, "test": {"lease": {"goWaitSeconds": 5}}}),
            ),
            (
                TestProfile::LOCAL_FILE,
                json!({"byckr": {"allowSystemDisk": false}}),
            ),
        ]);
        let profile = TestProfile::load_from(&folder);
        assert!(!profile.allow_system_disk());
        assert_eq!(profile.number(&["test", "lease", "goWaitSeconds"]), Some(5));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    #[should_panic(expected = "must hold a JSON object")]
    fn a_file_that_is_not_an_object_is_an_error() {
        let folder = folder(&[(TestProfile::BASE_FILE, json!([true]))]);
        let _ = TestProfile::load_from(&folder);
    }
}
