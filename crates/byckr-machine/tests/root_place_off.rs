//! Until slice L1-5 the new layout is switched off, so `byckr.volume`,
//! `byckr.folder` and `byckr.app` are refused (ADR 0036). These tests never
//! turn the switch on.

use std::path::PathBuf;

use byckr_machine::{ApplicationConfig, RootPlaceSettings};

const UNSUPPORTED: &str = "are not supported in this build yet";

fn place() -> PathBuf {
    PathBuf::from("/")
}

#[test]
fn every_new_place_flag_is_refused() {
    let app = Some("chat".to_owned());
    for flags in [
        RootPlaceSettings::new(None, Some(place()), None, None),
        RootPlaceSettings::new(None, None, Some(place()), None),
        RootPlaceSettings::new(None, None, None, app.clone()),
        RootPlaceSettings::new(Some(place()), Some(place()), None, app),
    ] {
        let error = flags.unwrap_err();
        assert!(error.contains(UNSUPPORTED), "{error}");
    }
}

#[test]
fn every_new_place_setting_is_refused() {
    let folder = byckr_test_support::TestFolder::unique("byckr-root-place-off");
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("application.json");
    for setting in [r#""volume":"/""#, r#""folder":"/""#, r#""app":"chat""#] {
        std::fs::write(&file, format!(r#"{{"byckr":{{{setting}}}}}"#)).unwrap();
        let error = ApplicationConfig::load(Some(&file)).err().unwrap();
        assert!(error.contains(UNSUPPORTED), "{setting}: {error}");
    }
    std::fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn a_root_works_as_before() {
    let flags = RootPlaceSettings::new(Some(place()), None, None, None).unwrap();
    assert_eq!(ApplicationConfig::root_at(None, flags), Ok(Some(place())));
}
