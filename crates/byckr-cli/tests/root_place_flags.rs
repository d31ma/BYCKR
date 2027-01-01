//! `--volume`, `--folder` and `--app` on the command line while the layout
//! of ADR 0036 is switched off: every command refuses them and writes nothing.

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};

use byckr_test_support::TestProfile;

struct Place(PathBuf);

impl Place {
    const BINARY: &'static str = env!("CARGO_BIN_EXE_byckr");
    const UNSUPPORTED: &'static str = "are not supported in this build yet";
    const FLAGS: [[&'static str; 2]; 3] = [["--volume", "."], ["--folder", "."], ["--app", "chat"]];

    fn new() -> Self {
        let folder = byckr_test_support::TestFolder::unique("byckr-place-flags");
        fs::create_dir_all(&folder).unwrap();
        Self(folder)
    }

    fn run(&self, arguments: &[&str]) -> Output {
        Command::new(Self::BINARY)
            .current_dir(&self.0)
            .args(arguments)
            .args(TestProfile::load().program_flags())
            .output()
            .unwrap()
    }

    fn require_refusal(&self, arguments: &[&str]) {
        let output = self.run(arguments);
        let error = String::from_utf8_lossy(&output.stderr).into_owned();
        assert!(!output.status.success(), "{arguments:?}");
        assert!(error.contains(Self::UNSUPPORTED), "{arguments:?}: {error}");
    }

    fn entries(&self) -> usize {
        fs::read_dir(&self.0).unwrap().count()
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn every_kind_of_command_refuses_the_new_place_flags() {
    let create = r#"{"op":"createCollection","collection":"users"}"#;
    let commands: [&[&str]; 5] = [
        &["exec", "--request", create],
        &["sql", "SELECT * FROM users"],
        &["verify"],
        &["version", "--json"],
        &["compact", "users"],
    ];
    let place = Place::new();
    for command in commands {
        for flag in Place::FLAGS {
            place.require_refusal(&[command, &flag].concat());
        }
    }
    assert_eq!(place.entries(), 0);
}

/// `namespace` does not read the `--allow-system-disk` of the test profile.
#[test]
fn the_namespace_command_refuses_the_new_place_flags() {
    let place = Place::new();
    let output = Command::new(Place::BINARY)
        .current_dir(&place.0)
        .args(["namespace", "list", "--volume", ".", "--app", "chat"])
        .output()
        .unwrap();
    let error = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(error.contains(Place::UNSUPPORTED), "{error}");
}

#[test]
fn a_command_refuses_the_new_place_settings() {
    let place = Place::new();
    fs::write(
        place.0.join("application.json"),
        r#"{"byckr":{"volume":".","app":"chat"}}"#,
    )
    .unwrap();
    place.require_refusal(&["sql", "SELECT * FROM users"]);
    assert_eq!(place.entries(), 1);
}

#[test]
fn a_new_place_flag_without_a_value_is_refused() {
    let place = Place::new();
    let output = place.run(&["sql", "SELECT * FROM users", "--volume"]);
    let error = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(error.contains("missing value for --volume"), "{error}");
}

#[test]
fn the_help_names_the_new_flags_and_their_properties() {
    let place = Place::new();
    let output = place.run(&["--help"]);
    let help = String::from_utf8_lossy(&output.stdout).into_owned();
    for text in [
        "--volume <path>",
        "--folder <path>",
        "--app <name>",
        "byckr.volume",
        "byckr.folder",
        "byckr.app",
    ] {
        assert!(help.contains(text), "{text}");
    }
}
