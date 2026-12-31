use std::fs;
use std::path::Path;

use crate::layout::{AppFolder, AppName, GuardFiles, RootLayout, ToolFolder};

use super::{TestDrive, marker, names_in, prepare, probe};

const VERSION: &str = "26.50.02";

fn app(volume_root: &Path, name: &str) -> RootLayout {
    RootLayout::on_volume(volume_root, AppName::parse(name).expect("a valid app name"))
}

#[test]
fn an_app_on_a_volume_is_in_the_tool_folder() {
    let layout = app(Path::new("/mnt/data"), "chat");
    assert_eq!(layout.app_folder(), Path::new("/mnt/data/.byckr/chat"));
    assert_eq!(
        layout,
        RootLayout::checked("/mnt/data/.byckr/chat".into()).unwrap()
    );
}

#[test]
fn a_root_in_the_tool_folder_knows_its_volume() {
    let layout = RootLayout::checked("/mnt/data/.byckr/chat".into()).unwrap();
    assert_eq!(layout.tool_folder(), Some(Path::new("/mnt/data/.byckr")));
    assert_eq!(layout.volume_root(), Some(Path::new("/mnt/data")));
}

#[test]
fn a_root_in_another_folder_has_no_volume() {
    let layout = RootLayout::checked("/mnt/data/chat".into()).unwrap();
    assert_eq!(layout.tool_folder(), None);
    assert_eq!(layout.volume_root(), None);
}

#[test]
fn a_new_app_makes_the_tool_folder_and_puts_everything_in_it() {
    let drive = TestDrive::new();
    let layout = app(&drive.0, "chat");
    prepare(&layout, VERSION).unwrap();
    assert_eq!(names_in(&drive.0), [".byckr"]);
    assert_eq!(names_in(&drive.0.join(".byckr")), ["chat", "format.json"]);
    assert_eq!(
        names_in(&drive.0.join(".byckr/chat")),
        [".buckets", ".collections", ".fylo-catalog", ".state"]
    );
    assert!(GuardFiles::are_in_place(layout.app_folder()).unwrap());
}

#[test]
fn two_apps_share_one_tool_folder() {
    let drive = TestDrive::new();
    prepare(&app(&drive.0, "chat"), VERSION).unwrap();
    let first = ToolFolder::open(&drive.0).unwrap();
    prepare(&app(&drive.0, "photos"), "27.01.01").unwrap();
    assert_eq!(ToolFolder::open(&drive.0).unwrap(), first);
    assert_eq!(names_in(first.path()), ["chat", "format.json", "photos"]);
}

#[test]
fn an_app_in_a_foreign_tool_folder_is_refused_and_nothing_is_written() {
    let drive = TestDrive::new();
    let tool_folder = drive.0.join(".byckr");
    fs::create_dir(&tool_folder).unwrap();
    fs::write(tool_folder.join("notes.txt"), b"text").unwrap();
    let error = AppFolder::prepare(&app(&drive.0, "chat"), VERSION, |_| {
        panic!("a refused folder is not probed")
    })
    .unwrap_err();
    assert_eq!(error.code().as_str(), "ENOTBYCKRROOT");
    assert_eq!(names_in(&tool_folder), ["notes.txt"]);
}

#[test]
fn an_app_in_another_folder_gets_no_tool_folder() {
    let drive = TestDrive::new();
    let layout = RootLayout::waived(drive.0.join("chat"));
    AppFolder::prepare(&layout, VERSION, |_| Ok(probe())).unwrap();
    assert_eq!(names_in(&drive.0), ["chat"]);
}

#[test]
fn an_app_folder_with_the_former_state_name_is_refused_and_left_alone() {
    let drive = TestDrive::new();
    let layout = drive.layout("chat");
    let former_state = layout.app_folder().join(".fylo");
    fs::create_dir_all(&former_state).unwrap();
    marker(VERSION)
        .write(&former_state.join("format.json"))
        .unwrap();
    let error = prepare(&layout, VERSION).unwrap_err();
    assert_eq!(error.code().as_str(), "ENOTBYCKRROOT");
    assert_eq!(names_in(layout.app_folder()), [".fylo"]);
    assert_eq!(names_in(&former_state), ["format.json"]);
}
