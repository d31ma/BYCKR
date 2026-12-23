use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};

use byckr_test_support::TestFolder;

struct DirectCommandRoot(PathBuf);

impl DirectCommandRoot {
    const BINARY: &'static str = env!("CARGO_BIN_EXE_byckr");
    const INCOMPLETE: [&'static [&'static str]; 15] = [
        &["checkout"],
        &["commit"],
        &["restore-commit"],
        &["merge"],
        &["get", "users"],
        &["latest"],
        &["latest", "users"],
        &["index"],
        &["index", "words"],
        &["rebuild"],
        &["reshard", "users"],
        &["deleted"],
        &["restore", "users"],
        &["schema", "inspect"],
        &["sql"],
    ];

    fn new() -> Self {
        let folder = TestFolder::unique("byckr-direct-command-root");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("application.json"), "{}").unwrap();
        Self(folder)
    }

    fn root(&self) -> PathBuf {
        self.0.join("root")
    }

    fn run(&self, arguments: &[&str]) -> Output {
        Command::new(Self::BINARY)
            .args(arguments)
            .arg("--allow-system-disk")
            .arg("--root")
            .arg(self.root())
            .arg("--config")
            .arg(self.0.join("application.json"))
            .current_dir(&self.0)
            .output()
            .unwrap()
    }

    fn leaves_a_folder(arguments: &[&str]) -> bool {
        let place = Self::new();
        let output = place.run(arguments);
        assert!(!output.status.success(), "{arguments:?}: {output:?}");
        let message = String::from_utf8_lossy(&output.stderr);
        assert!(
            message.contains("missing") || message.contains("usage"),
            "{arguments:?}: {message}"
        );
        place.root().exists()
    }
}

impl Drop for DirectCommandRoot {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_direct_command_with_a_missing_argument_creates_no_folder() {
    let mut left = DirectCommandRoot::INCOMPLETE.to_vec();
    left.retain(|arguments| DirectCommandRoot::leaves_a_folder(arguments));
    assert!(left.is_empty(), "these commands left a folder: {left:?}");
}

#[test]
fn a_complete_direct_command_creates_the_folder() {
    let place = DirectCommandRoot::new();
    let output = place.run(&["status"]);
    assert!(output.status.success(), "{output:?}");
    assert!(place.root().is_dir());
}
