//! `byckr.volume`, `byckr.folder` and `byckr.app`, and the flags over them
//! (ADR 0036 section 7), with the new layout switched on for this process.
#![cfg(unix)]

use std::path::PathBuf;

use byckr_machine::{ApplicationConfig, NamespaceSeparation, RootPlaceSettings};

struct Fixture(PathBuf);

impl Fixture {
    const TOP_FOLDER: &'static str = "/";
    const ONE_PLACE: &'static str = "only one of --root, --volume and --folder";

    fn new() -> Self {
        NamespaceSeparation::enable_for_tests();
        let folder = byckr_test_support::TestFolder::unique("byckr-root-place");
        std::fs::create_dir_all(&folder).unwrap();
        Self(std::fs::canonicalize(folder).unwrap())
    }

    fn config(&self, section: &str) -> PathBuf {
        let path = self.0.join("application.json");
        std::fs::write(&path, format!(r#"{{"byckr":{section}}}"#)).unwrap();
        path
    }

    fn root(
        &self,
        section: &str,
        flags: Result<RootPlaceSettings, String>,
    ) -> Result<Option<PathBuf>, String> {
        ApplicationConfig::root_at(Some(&self.config(section)), flags?)
    }

    fn error(&self, section: &str, flags: Result<RootPlaceSettings, String>) -> String {
        self.root(section, flags).unwrap_err()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_volume_and_an_app_name_the_app_folder_in_the_tool_folder() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(
        None,
        Some(PathBuf::from(Fixture::TOP_FOLDER)),
        None,
        Some(String::from("chat")),
    );
    assert_eq!(
        fixture.root("{}", flags),
        Ok(Some(PathBuf::from("/.byckr/chat")))
    );
}

#[test]
fn the_settings_name_the_same_place_as_the_flags() {
    let fixture = Fixture::new();
    let section = r#"{"volume":"/","app":"chat"}"#;
    assert_eq!(
        fixture.root(section, Ok(RootPlaceSettings::default())),
        Ok(Some(PathBuf::from("/.byckr/chat")))
    );
}

#[test]
fn load_sets_the_root_from_the_settings() {
    let fixture = Fixture::new();
    let config = fixture.config(r#"{"volume":"/","app":"chat"}"#);
    let loaded = ApplicationConfig::load(Some(&config)).unwrap();
    assert_eq!(loaded.root, Some(PathBuf::from("/.byckr/chat")));
}

#[test]
fn a_folder_setting_is_relative_to_the_configuration_file() {
    let fixture = Fixture::new();
    let section = r#"{"folder":"team","app":"chat"}"#;
    let expected = fixture.0.join("team").join(".byckr").join("chat");
    assert_eq!(
        fixture.root(section, Ok(RootPlaceSettings::default())),
        Ok(Some(expected))
    );
}

#[test]
fn a_folder_does_not_need_to_be_a_volume_root() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(
        None,
        None,
        Some(fixture.0.clone()),
        Some(String::from("chat")),
    );
    let expected = fixture.0.join(".byckr").join("chat");
    assert_eq!(fixture.root("{}", flags), Ok(Some(expected)));
}

#[test]
fn a_sub_folder_is_refused_as_a_volume() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(
        None,
        Some(fixture.0.clone()),
        None,
        Some(String::from("chat")),
    );
    let error = fixture.error("{}", flags);
    assert!(error.contains("volume root"), "{error}");
}

#[test]
fn two_place_flags_together_are_refused() {
    let place = || Some(PathBuf::from("/data"));
    for (root, volume, folder) in [
        (place(), place(), None),
        (place(), None, place()),
        (None, place(), place()),
        (place(), place(), place()),
    ] {
        let fixture = Fixture::new();
        let flags = RootPlaceSettings::new(root, volume, folder, None);
        let error = fixture.error("{}", flags);
        assert!(error.contains(Fixture::ONE_PLACE), "{error}");
    }
}

#[test]
fn two_place_settings_together_are_refused() {
    let fixture = Fixture::new();
    let error = fixture.error(
        r#"{"root":"a","volume":"/","app":"chat"}"#,
        Ok(RootPlaceSettings::default()),
    );
    assert!(error.contains(Fixture::ONE_PLACE), "{error}");
}

#[test]
fn a_place_flag_replaces_the_place_setting() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(
        None,
        Some(PathBuf::from(Fixture::TOP_FOLDER)),
        None,
        Some(String::from("chat")),
    );
    assert_eq!(
        fixture.root(r#"{"root":"old"}"#, flags),
        Ok(Some(PathBuf::from("/.byckr/chat")))
    );
}

#[test]
fn a_root_flag_replaces_the_volume_and_app_settings() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(Some(PathBuf::from("/data/chat")), None, None, None);
    let section = r#"{"volume":"/","app":"mail"}"#;
    assert_eq!(
        fixture.root(section, flags),
        Ok(Some(PathBuf::from("/data/chat")))
    );
}

#[test]
fn a_flag_and_a_setting_complete_each_other() {
    let fixture = Fixture::new();
    let volume = RootPlaceSettings::new(None, Some(PathBuf::from(Fixture::TOP_FOLDER)), None, None);
    let name = RootPlaceSettings::new(None, None, None, Some(String::from("chat")));
    let expected = Ok(Some(PathBuf::from("/.byckr/chat")));
    assert_eq!(fixture.root(r#"{"app":"chat"}"#, volume), expected);
    assert_eq!(fixture.root(r#"{"volume":"/"}"#, name), expected);
}

#[test]
fn an_app_flag_replaces_the_app_setting() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(None, None, None, Some(String::from("mail")));
    let section = r#"{"volume":"/","app":"chat"}"#;
    assert_eq!(
        fixture.root(section, flags),
        Ok(Some(PathBuf::from("/.byckr/mail")))
    );
}

#[test]
fn a_volume_without_an_app_is_refused() {
    let fixture = Fixture::new();
    let error = fixture.error(r#"{"volume":"/"}"#, Ok(RootPlaceSettings::default()));
    assert!(error.contains("need --app"), "{error}");
}

#[test]
fn an_app_without_a_volume_or_folder_is_refused() {
    let fixture = Fixture::new();
    for section in [r#"{"app":"chat"}"#, r#"{"app":"chat","root":"data"}"#] {
        let error = fixture.error(section, Ok(RootPlaceSettings::default()));
        assert!(
            error.contains("--app needs --volume or --folder"),
            "{error}"
        );
    }
}

#[test]
fn an_app_name_that_breaks_the_rule_is_refused() {
    let fixture = Fixture::new();
    for name in ["Chat", "tool", "../chat", ".state"] {
        let flags = RootPlaceSettings::new(
            None,
            Some(PathBuf::from(Fixture::TOP_FOLDER)),
            None,
            Some(String::from(name)),
        );
        let error = fixture.error("{}", flags);
        assert!(error.starts_with("EAPPNAME"), "{name}: {error}");
    }
}

#[test]
fn no_place_gives_no_root() {
    let fixture = Fixture::new();
    assert_eq!(
        fixture.root("{}", Ok(RootPlaceSettings::default())),
        Ok(None)
    );
}

#[test]
fn nothing_is_written_while_the_place_is_worked_out() {
    let fixture = Fixture::new();
    let flags = RootPlaceSettings::new(
        None,
        None,
        Some(fixture.0.clone()),
        Some(String::from("chat")),
    );
    fixture.root("{}", flags).unwrap();
    assert!(!fixture.0.join(".byckr").exists());
}
