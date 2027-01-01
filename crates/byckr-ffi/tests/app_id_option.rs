//! `appId` in the options of `byckr_open`: a desktop host keeps its database
//! in its own app's data folder (ADR 0032 section 5). The app id counts for
//! one open, never for the whole process.
//!
//! Every test installs the placement of a host that asked for nothing,
//! because the repository's test profile allows the system disk otherwise.

#![allow(unsafe_code, reason = "these tests call the C ABI as a C host does")]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use byckr_ffi::{ByckrBytes, ByckrStatus, CAbi};
use byckr_storage_native::RootPlacement;
use serde_json::{Value, json};

/// The data folder of a throwaway app, removed when the test ends.
struct App {
    id: String,
    folder: PathBuf,
    /// The installed placement belongs to the process, so tests that share a
    /// process take turns.
    _turn: MutexGuard<'static, ()>,
}

impl App {
    const KEY: [u8; 32] = [7; 32];

    fn new() -> Self {
        static TURN: Mutex<()> = Mutex::new(());
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        RootPlacement::DataDisk.install();
        let id = format!(
            "com.example.byckr-c-host-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let folder = Self::data_home().join(&id);
        fs::create_dir_all(&folder).unwrap();
        Self {
            id,
            folder,
            _turn: turn,
        }
    }

    #[cfg(target_os = "macos")]
    fn data_home() -> PathBuf {
        std::env::home_dir()
            .unwrap()
            .join("Library/Application Support")
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    fn data_home() -> PathBuf {
        std::env::var_os("XDG_DATA_HOME").map_or_else(
            || std::env::home_dir().unwrap().join(".local/share"),
            PathBuf::from,
        )
    }

    #[cfg(windows)]
    fn data_home() -> PathBuf {
        PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
    }

    fn create_plain(&self) -> Value {
        json!({"appId": self.id, "create": {"mode": "plain"}})
    }

    fn admin(&self) -> String {
        let reference = format!("file:{}", self.folder.join("admin.pem").display());
        let mut out = ByckrBytes::empty();
        // SAFETY: `reference` addresses its length; `out` is writable.
        let status = unsafe {
            CAbi::byckr_identity_create(reference.as_ptr(), reference.len(), &raw mut out)
        };
        // SAFETY: `out` came from the call above and is freed once.
        unsafe { CAbi::byckr_bytes_free(out) };
        assert_eq!(status, ByckrStatus::Ok);
        reference
    }
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// What one `byckr_open` answered.
struct Opened {
    status: ByckrStatus,
    root: u64,
    error: Value,
}

impl Opened {
    fn new(path: &Path, options: &str, key: &[u8]) -> Self {
        let path = path.to_str().unwrap();
        let mut root = 0_u64;
        let mut error = ByckrBytes::empty();
        // SAFETY: every pointer addresses its length for the call, and both
        // outputs are writable.
        let status = unsafe {
            CAbi::byckr_open(
                path.as_ptr(),
                path.len(),
                options.as_ptr(),
                options.len(),
                key.as_ptr(),
                key.len(),
                &raw mut root,
                &raw mut error,
            )
        };
        Self {
            status,
            root,
            error: Self::taken(error),
        }
    }

    fn with_options(path: &Path, options: &Value) -> Self {
        Self::new(path, &options.to_string(), &[])
    }

    fn taken(bytes: ByckrBytes) -> Value {
        if bytes.len == 0 {
            return Value::Null;
        }
        // SAFETY: BYCKR handed out this buffer with its length.
        let text = unsafe { std::slice::from_raw_parts(bytes.ptr, bytes.len) };
        let value = serde_json::from_slice(text).unwrap();
        // SAFETY: the buffer is freed once and not read again.
        unsafe { CAbi::byckr_bytes_free(bytes) };
        value
    }

    fn close(self) {
        assert_eq!(self.status, ByckrStatus::Ok, "{}", self.error);
        // SAFETY: a null error slot is ignored.
        let closed = unsafe { CAbi::byckr_close(self.root, std::ptr::null_mut()) };
        assert_eq!(closed, ByckrStatus::Ok);
    }

    fn refused_by_the_disk_rule(&self) {
        self.refused_with(ByckrStatus::Error, "ESYSTEMDISK");
    }

    fn refused_with(&self, status: ByckrStatus, code: &str) {
        assert_eq!(self.status, status, "{}", self.error);
        assert_eq!(self.error["code"], code, "{}", self.error);
    }
}

#[test]
fn a_database_in_the_apps_data_folder_is_made_and_opened_again() {
    let app = App::new();
    let path = app.folder.join("app.vdbx");

    Opened::with_options(&path, &app.create_plain()).close();

    assert!(path.is_file());
    Opened::with_options(&path, &json!({"appId": app.id})).close();
}

#[test]
fn a_folder_root_opens_in_the_apps_data_folder() {
    let app = App::new();
    let path = app.folder.join("store");

    Opened::with_options(&path, &json!({"appId": app.id})).close();

    assert!(path.is_dir());
}

#[test]
fn an_encrypted_and_a_protected_database_take_the_app_id_too() {
    let app = App::new();
    let encrypted = json!({"appId": app.id, "create": {"mode": "encrypted"}});
    let protected = json!({
        "appId": app.id,
        "create": {"mode": "protected", "admin": app.admin()},
    });

    Opened::new(
        &app.folder.join("encrypted.vdbx"),
        &encrypted.to_string(),
        &App::KEY,
    )
    .close();
    Opened::with_options(&app.folder.join("protected.vdbx"), &protected).close();
}

#[test]
fn a_host_that_sends_no_app_id_is_judged_as_before() {
    let app = App::new();
    let path = app.folder.join("app.vdbx");
    let create = json!({"create": {"mode": "plain"}});

    Opened::with_options(&path, &create).refused_by_the_disk_rule();
    assert!(!path.exists(), "a refused database is never made");
    Opened::with_options(&path, &app.create_plain()).close();
    Opened::new(&path, "", &[]).refused_by_the_disk_rule();
}

#[test]
fn a_database_outside_the_apps_data_folder_is_refused() {
    let app = App::new();
    let outside = App::data_home().join(format!("{}-outside.vdbx", app.id));

    let opened = Opened::with_options(&outside, &app.create_plain());

    opened.refused_by_the_disk_rule();
    assert!(!outside.exists(), "a refused database is never made");
}

#[test]
fn a_wrong_app_id_is_refused_before_anything_is_written() {
    let app = App::new();
    let path = app.folder.join("app.vdbx");
    for id in ["../x", "a/b", "a\\b", "..", ".hidden", ""] {
        let options = json!({"appId": id, "create": {"mode": "plain"}});

        let opened = Opened::with_options(&path, &options);

        opened.refused_with(ByckrStatus::InvalidArgument, "EBADREQUEST");
        let message = opened.error["message"].as_str().unwrap();
        assert!(message.starts_with("app id"), "{message}");
        assert!(!path.exists(), "a refused database is never made");
    }
}
