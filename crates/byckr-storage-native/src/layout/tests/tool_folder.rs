use std::fs;
use std::path::PathBuf;
use std::sync::Barrier;

use crate::NativeStorageError;
use crate::layout::{ToolFolder, ToolMarker};

use super::{TestDrive, names_in};

const VERSION: &str = "26.12.0403";

impl TestDrive {
    fn tool_path(&self) -> PathBuf {
        ToolFolder::path_in(&self.0)
    }

    fn make_tool_folder(&self) -> Result<ToolFolder, NativeStorageError> {
        ToolFolder::make(&self.0, VERSION)
    }
}

#[test]
fn the_folder_is_hidden_and_has_the_name_of_the_tool() {
    let drive = TestDrive::new();
    assert_eq!(drive.tool_path(), drive.0.join(".byckr"));
}

#[test]
fn a_new_folder_gets_its_marker_and_nothing_else() {
    let drive = TestDrive::new();
    let folder = drive.make_tool_folder().unwrap();
    assert_eq!(folder.path(), drive.tool_path());
    assert_eq!(folder.marker().created_by(), VERSION);
    assert_eq!(names_in(&drive.0), [".byckr"]);
    assert_eq!(names_in(folder.path()), ["format.json"]);
}

#[test]
fn an_existing_folder_keeps_its_marker() {
    let drive = TestDrive::new();
    let first = drive.make_tool_folder().unwrap();
    fs::create_dir(first.path().join("chat")).unwrap();
    let second = ToolFolder::make(&drive.0, "27.01.0101").unwrap();
    assert_eq!(second, first);
    assert_eq!(names_in(first.path()), ["chat", "format.json"]);
}

#[test]
fn two_threads_make_one_folder_with_one_marker() {
    for _ in 0..50 {
        let drive = TestDrive::new();
        let start = Barrier::new(2);
        let make = || {
            start.wait();
            drive.make_tool_folder().unwrap()
        };
        let (first, second) = std::thread::scope(|scope| {
            let other = scope.spawn(make);
            (make(), other.join().unwrap())
        });
        assert_eq!(first, second);
        assert_eq!(ToolFolder::open(&drive.0).unwrap(), first);
        assert_eq!(names_in(first.path()), ["format.json"]);
    }
}

#[test]
fn an_empty_folder_gets_a_marker() {
    let drive = TestDrive::new();
    fs::create_dir(drive.tool_path()).unwrap();
    let made = drive.make_tool_folder().unwrap();
    assert_eq!(ToolFolder::open(&drive.0).unwrap(), made);
}

#[test]
fn a_part_file_of_a_stopped_program_does_not_block_the_folder() {
    let drive = TestDrive::new();
    fs::create_dir(drive.tool_path()).unwrap();
    fs::write(drive.tool_path().join("format.json.rust-1-2-3.tmp"), b"{").unwrap();
    assert!(drive.make_tool_folder().is_ok());
}

#[test]
fn a_foreign_folder_is_refused_and_left_alone() {
    let drive = TestDrive::new();
    fs::create_dir(drive.tool_path()).unwrap();
    fs::write(drive.tool_path().join("photo.jpg"), b"bytes").unwrap();
    for refused in [drive.make_tool_folder(), ToolFolder::open(&drive.0)] {
        let error = refused.unwrap_err();
        assert_eq!(error.code().as_str(), "ENOTBYCKRROOT");
        let path = drive.tool_path().display().to_string();
        assert!(error.message().contains(&path), "{}", error.message());
    }
    assert_eq!(names_in(&drive.tool_path()), ["photo.jpg"]);
    let photo = fs::read(drive.tool_path().join("photo.jpg")).unwrap();
    assert_eq!(photo, b"bytes");
}

#[test]
fn a_damaged_or_unknown_marker_is_refused_and_left_alone() {
    let unknown = r#"{"format":"byckr.tool-folder.v9","volumeId":"00112233445566778899aabbccddeeff","createdBy":"x"}"#;
    for text in ["{not json", unknown] {
        let drive = TestDrive::new();
        let marker_path = drive.tool_path().join("format.json");
        fs::create_dir(drive.tool_path()).unwrap();
        fs::write(&marker_path, text).unwrap();
        for refused in [drive.make_tool_folder(), ToolFolder::open(&drive.0)] {
            let error = refused.unwrap_err();
            assert_eq!(error.code().as_str(), "ENATIVE_METADATA");
            let path = marker_path.display().to_string();
            assert!(error.message().contains(&path), "{}", error.message());
        }
        assert_eq!(names_in(&drive.tool_path()), ["format.json"]);
        assert_eq!(fs::read_to_string(&marker_path).unwrap(), text);
    }
}

#[test]
fn opening_never_makes_anything() {
    let drive = TestDrive::new();
    let error = ToolFolder::open(&drive.0).unwrap_err();
    assert_eq!(error.code().as_str(), "ENATIVE_IO");
    assert!(names_in(&drive.0).is_empty());
    fs::create_dir(drive.tool_path()).unwrap();
    let error = ToolFolder::open(&drive.0).unwrap_err();
    assert_eq!(error.code().as_str(), "ENOTBYCKRROOT");
    assert!(names_in(&drive.tool_path()).is_empty());
}

#[test]
fn a_missing_volume_is_not_made() {
    let drive = TestDrive::new();
    let missing = drive.0.join("missing");
    let error = ToolFolder::make(&missing, VERSION).unwrap_err();
    assert_eq!(error.code().as_str(), "ENATIVE_IO");
    assert!(!missing.exists());
}

#[test]
fn a_file_with_the_name_of_the_folder_is_refused() {
    let drive = TestDrive::new();
    fs::write(drive.tool_path(), b"text").unwrap();
    let error = drive.make_tool_folder().unwrap_err();
    assert_eq!(error.code().as_str(), "ENATIVE_WRONG_TYPE");
    assert_eq!(fs::read(drive.tool_path()).unwrap(), b"text");
}

#[test]
fn a_bad_version_is_refused_before_anything_is_made() {
    let drive = TestDrive::new();
    let error = ToolFolder::make(&drive.0, "").unwrap_err();
    assert_eq!(error.code().as_str(), "ENATIVE_METADATA");
    assert!(names_in(&drive.0).is_empty());
}

#[cfg(unix)]
#[test]
fn a_linked_folder_is_refused() {
    let drive = TestDrive::new();
    let elsewhere = drive.0.join("elsewhere");
    fs::create_dir(&elsewhere).unwrap();
    std::os::unix::fs::symlink(&elsewhere, drive.tool_path()).unwrap();
    let error = drive.make_tool_folder().unwrap_err();
    assert_eq!(error.code().as_str(), "ENATIVE_WRONG_TYPE");
    assert!(names_in(&elsewhere).is_empty());
}

#[cfg(unix)]
mod read_only_parent {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};

    use super::{TestDrive, ToolFolder, ToolMarker, VERSION, names_in};

    struct ReadOnlyFolder(PathBuf);

    impl ReadOnlyFolder {
        fn close(path: &Path) -> Self {
            Self::set_mode(path, 0o555);
            Self(path.to_path_buf())
        }

        fn set_mode(path: &Path, mode: u32) {
            fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
        }

        fn stops_this_user(&self) -> bool {
            fs::create_dir(self.0.join("write-test")).is_err()
        }
    }

    impl Drop for ReadOnlyFolder {
        fn drop(&mut self) {
            Self::set_mode(&self.0, 0o755);
        }
    }

    #[test]
    fn a_ready_folder_works() {
        let drive = TestDrive::new();
        let made = drive.make_tool_folder().unwrap();
        let _closed = ReadOnlyFolder::close(&drive.0);
        assert_eq!(drive.make_tool_folder().unwrap(), made);
        assert_eq!(ToolFolder::open(&drive.0).unwrap(), made);
    }

    #[test]
    fn an_empty_folder_from_an_administrator_works() {
        let drive = TestDrive::new();
        fs::create_dir(drive.tool_path()).unwrap();
        let _closed = ReadOnlyFolder::close(&drive.0);
        let made = drive.make_tool_folder().unwrap();
        assert_eq!(made.marker().created_by(), VERSION);
    }

    #[test]
    fn a_missing_folder_gives_a_clear_error() {
        let drive = TestDrive::new();
        let closed = ReadOnlyFolder::close(&drive.0);
        if !closed.stops_this_user() {
            return;
        }
        let error = drive.make_tool_folder().unwrap_err();
        assert_eq!(error.code().as_str(), "ENATIVE_IO");
        let path = drive.tool_path().display().to_string();
        assert!(error.message().contains(&path), "{}", error.message());
        assert!(
            error.message().contains("administrator"),
            "{}",
            error.message()
        );
        assert!(names_in(&drive.0).is_empty());
    }

    #[test]
    fn a_folder_that_is_not_writable_gives_a_clear_error() {
        let drive = TestDrive::new();
        fs::create_dir(drive.tool_path()).unwrap();
        let closed = ReadOnlyFolder::close(&drive.tool_path());
        if !closed.stops_this_user() {
            return;
        }
        let error = drive.make_tool_folder().unwrap_err();
        assert_eq!(error.code().as_str(), "ENATIVE_IO");
        assert!(
            error.message().contains("administrator"),
            "{}",
            error.message()
        );
        let marker = ToolMarker::read(&drive.tool_path().join("format.json")).unwrap();
        assert_eq!(marker, None);
    }
}
