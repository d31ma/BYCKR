//! A host opens a root in its own app's data folder on the system disk with
//! `OpenOptions::with_app_id` (ADR 0032, "Amendment: BY-G3"). The app id
//! counts for one open, never for the whole process.
//!
//! Every test installs the placement of a host that asked for nothing,
//! because the repository's test profile allows the system disk otherwise.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use byckr::{
    AccessTrust, ClaimOptions, DatabaseCreation, DatabaseKey, Identity, KeyReference, OpenOptions,
    PublishOptions, Root,
};
use byckr_storage_native::{
    AppId, CollectionKind, CollectionLayout, DatabaseIdentity, DatabaseRekey, DocumentRekey,
    FieldKeys, NativeWriteRoot, PutDocumentOptions, RecordAccessMigration, RootOpenOptions,
    RootPlacement,
};
use serde_json::{Map, Value, json};

/// The data folder of a throwaway app, removed when the test ends.
struct App {
    id: String,
    folder: PathBuf,
    /// The installed placement belongs to the process, so tests that share a
    /// process take turns.
    _turn: MutexGuard<'static, ()>,
}

impl App {
    const REFUSED: &'static str = "ESYSTEMDISK";
    const RECORD: &'static str = "4UUB32VGUDW";
    const REMOTE_ROOT: &'static str = "EREMOTEROOT";
    const NETWORK_ROOTS: &'static str = "BYCKR_TEST_NETWORK_ROOTS";

    fn new() -> Self {
        static TURN: Mutex<()> = Mutex::new(());
        let turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        RootPlacement::DataDisk.install();
        let id = Self::unused_id();
        let folder = Self::data_home().join(&id);
        fs::create_dir_all(&folder).unwrap();
        Self {
            id,
            folder,
            _turn: turn,
        }
    }

    fn unused_id() -> String {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        format!(
            "com.example.byckr-app-folder-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        )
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

    fn options(&self) -> OpenOptions {
        OpenOptions::default().with_app_id(&self.id).unwrap()
    }

    fn placement(&self) -> RootPlacement {
        RootPlacement::AppOwned(AppId::parse(&self.id).unwrap())
    }

    /// Every pair of settings that must place a file in this app's folder:
    /// the one of the process, and the one of the open. The open's counts
    /// first, then the process's.
    fn settings(&self) -> [(RootPlacement, Option<RootPlacement>); 3] {
        let other = RootPlacement::AppOwned(AppId::parse(&Self::unused_id()).unwrap());
        [
            (RootPlacement::DataDisk, Some(self.placement())),
            (other, Some(self.placement())),
            (self.placement(), None),
        ]
    }

    /// Run `operation` in a new folder of the app under each of the
    /// [`Self::settings`].
    fn under_each_setting(&self, operation: impl Fn(&Path, Option<RootPlacement>)) {
        for (index, (process, own)) in self.settings().into_iter().enumerate() {
            let folder = self.folder.join(index.to_string());
            fs::create_dir(&folder).unwrap();
            process.install();
            operation(&folder, own);
        }
        RootPlacement::DataDisk.install();
    }

    /// A folder root named `store` in `folder` with one record.
    fn filled(folder: &Path, own: Option<RootPlacement>) -> NativeWriteRoot {
        let path = folder.join("store");
        fs::create_dir(&path).unwrap();
        let root = Self::writer(&path, own);
        Self::add_record(&root);
        root
    }

    /// As [`Self::filled`], with the record in the segment layout.
    fn segmented(folder: &Path, own: Option<RootPlacement>) -> NativeWriteRoot {
        let root = Self::filled(folder, own);
        root.migrate_layout("records", CollectionLayout::Segments)
            .unwrap();
        root
    }

    /// A database named `store.vdbx` in `folder` with one record, opened
    /// with `add`'s access.
    fn database(
        folder: &Path,
        creation: &DatabaseCreation,
        own: Option<RootPlacement>,
        add: impl Fn(RootOpenOptions) -> RootOpenOptions,
    ) -> NativeWriteRoot {
        let path = folder.join("store.vdbx");
        creation
            .create_with_options(&path, &Self::open_options(own.as_ref()))
            .unwrap();
        let options = add(RootOpenOptions::new(&path).with_placement(own));
        let root = NativeWriteRoot::open_profiled(options).unwrap();
        Self::add_record(&root);
        root
    }

    fn open_options(own: Option<&RootPlacement>) -> OpenOptions {
        match own {
            Some(RootPlacement::AppOwned(app)) => {
                OpenOptions::default().with_app_id(app.as_str()).unwrap()
            }
            _ => OpenOptions::default(),
        }
    }

    fn writer(path: &Path, own: Option<RootPlacement>) -> NativeWriteRoot {
        NativeWriteRoot::open_profiled(RootOpenOptions::new(path).with_placement(own)).unwrap()
    }

    fn add_record(root: &NativeWriteRoot) {
        root.create_collection("records", CollectionKind::Document, None)
            .unwrap();
        root.put_document(
            "records",
            Self::RECORD,
            br#"{"n":1}"#,
            PutDocumentOptions::default(),
        )
        .unwrap();
    }

    fn key_reference(folder: &Path) -> KeyReference {
        let file = folder.join("admin.pem");
        KeyReference::parse(&format!("file:{}", file.display())).unwrap()
    }

    /// A new identity whose key file is in the app's folder.
    fn identity(folder: &Path) -> Identity {
        Identity::create(&Self::key_reference(folder)).unwrap()
    }

    fn saved_identity(folder: &Path) -> Identity {
        Identity::open(&Self::key_reference(folder)).unwrap()
    }

    fn pinned(folder: &Path) -> DatabaseIdentity {
        let admin = Self::identity(folder);
        let anchor = AccessTrust::Pinned(admin.id().clone());
        DatabaseIdentity::new(admin, anchor)
    }

    fn network_bases() -> Vec<PathBuf> {
        std::env::var_os(Self::NETWORK_ROOTS)
            .map(|list| std::env::split_paths(&list).collect())
            .unwrap_or_default()
    }

    fn refusal(path: &Path, options: OpenOptions) -> String {
        Root::open(path, options).unwrap_err().code().to_owned()
    }
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

fn fields(value: &Value) -> Map<String, Value> {
    value.as_object().unwrap().clone()
}

#[test]
fn a_root_in_the_apps_data_folder_keeps_its_data_between_opens() {
    let app = App::new();
    let path = app.folder.join("store");
    let root = Root::open(&path, app.options()).unwrap();
    root.create_collection("answers").unwrap();
    let answer = fields(&json!({"question": "why", "score": 1}));
    let id = root.collection("answers").put(answer.clone()).unwrap();
    root.close().unwrap();

    let root = Root::open(&path, app.options()).unwrap();

    assert_eq!(root.collection("answers").get(&id).unwrap(), Some(answer));
    root.close().unwrap();
}

#[test]
fn without_an_app_id_the_same_folder_is_refused() {
    let app = App::new();
    let path = app.folder.join("store");
    Root::open(&path, app.options()).unwrap().close().unwrap();

    assert_eq!(App::refusal(&path, OpenOptions::default()), App::REFUSED);
    let unused = app.folder.join("unused");
    assert_eq!(App::refusal(&unused, OpenOptions::default()), App::REFUSED);
    assert!(!unused.exists(), "a refused root is never created");
}

#[test]
fn a_folder_outside_the_apps_data_folder_is_refused() {
    let app = App::new();
    let outside = App::data_home().join(format!("{}-outside", app.id));

    let refused = Root::open(&outside, app.options()).unwrap_err();

    assert_eq!(refused.code(), App::REFUSED, "{refused}");
    let reason = format!("is outside the folder of app {}", app.id);
    assert!(refused.message().contains(&reason), "{refused}");
    assert!(!outside.exists(), "a refused root is never created");
}

#[test]
fn an_app_id_that_leaves_its_folder_is_refused() {
    for id in ["../x", "a/../b", "a/b", "a\\b", "..", ""] {
        let refused = OpenOptions::default().with_app_id(id).unwrap_err();
        assert_eq!(refused.code(), "EBADREQUEST", "{refused}");
        assert!(refused.message().contains("app id"), "{refused}");
    }
}

/// Opt-in, as in `byckr-cli`'s `system_disk.rs`: every folder in
/// `BYCKR_TEST_NETWORK_ROOTS` is on a network share. The unit tests of
/// `RootFilesystem` prove the same rule without a share.
#[test]
fn a_network_folder_is_refused_with_an_app_id() {
    let app = App::new();
    for base in App::network_bases() {
        let path = base.join(&app.id);
        assert_eq!(App::refusal(&path, app.options()), App::REMOTE_ROOT);
        assert!(!path.exists(), "a refused root is never created");
    }
}

#[test]
fn two_open_roots_keep_their_own_app_ids() {
    let first = App::new();
    let second_id = App::unused_id();
    let second_folder = App::data_home().join(&second_id);
    let second_options = || OpenOptions::default().with_app_id(&second_id).unwrap();
    let one = Root::open(first.folder.join("store"), first.options()).unwrap();
    let two = Root::open(second_folder.join("store"), second_options()).unwrap();

    one.create_collection("records").unwrap();
    two.create_collection("records").unwrap();
    one.collection("records")
        .put(fields(&json!({"n": 1})))
        .unwrap();
    two.collection("records")
        .put(fields(&json!({"n": 2})))
        .unwrap();
    let crossed = App::refusal(&first.folder.join("other"), second_options());

    one.close().unwrap();
    two.close().unwrap();
    fs::remove_dir_all(&second_folder).unwrap();
    assert_eq!(crossed, App::REFUSED);
}

/// A closing process opens each root again to checkpoint its logs.
#[test]
fn the_logs_of_a_root_in_the_apps_data_folder_are_checkpointed() {
    let app = App::new();
    let root = Root::open(app.folder.join("store"), app.options()).unwrap();
    root.create_collection("records").unwrap();
    root.collection("records")
        .put(fields(&json!({"n": 1})))
        .unwrap();
    let canonical = fs::canonicalize(root.path()).unwrap();

    NativeWriteRoot::close_logs_under(canonical).unwrap();

    root.close().unwrap();
}

#[test]
fn a_queue_works_in_the_apps_data_folder() {
    let app = App::new();
    let root = Root::open(app.folder.join("store"), app.options()).unwrap();
    let jobs = root.queue("jobs");
    jobs.publish(json!({"n": 1}), &PublishOptions::default())
        .unwrap();

    let claimed = jobs.claim("worker", ClaimOptions::default()).unwrap();

    assert_eq!(claimed.len(), 1);
    drop(claimed);
    root.close().unwrap();
}

#[test]
fn an_existing_database_file_opens_in_the_apps_data_folder() {
    let app = App::new();
    let path = app.folder.join("store.vdbx");
    DatabaseCreation::Plain
        .create_with_options(&path, &app.options())
        .unwrap();

    assert_eq!(App::refusal(&path, OpenOptions::default()), App::REFUSED);
    let root = Root::open(&path, app.options()).unwrap();
    root.create_collection("records").unwrap();
    let id = root
        .collection("records")
        .put(fields(&json!({"n": 1})))
        .unwrap();
    root.close().unwrap();
    let root = Root::open(&path, app.options()).unwrap();

    assert!(root.collection("records").get(&id).unwrap().is_some());
    root.close().unwrap();
}

/// The documents hold no encrypted value, so a rekey writes them as they are.
struct UnchangedDocuments;

impl DocumentRekey for UnchangedDocuments {
    fn rekey_document(&self, _: &str, body: &[u8], _: &FieldKeys) -> Result<Vec<u8>, String> {
        Ok(body.to_vec())
    }
}

fn shared_key(label: &str) -> DatabaseKey {
    DatabaseKey::new(label.repeat(32))
}

#[test]
fn a_new_database_file_is_made_in_the_apps_data_folder() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let creations = [
            DatabaseCreation::Plain,
            DatabaseCreation::Encrypted(shared_key("a")),
            DatabaseCreation::Protected(App::identity(folder)),
        ];
        for (index, creation) in creations.iter().enumerate() {
            let path = folder.join(format!("{index}.vdbx"));
            creation
                .create_with_options(&path, &App::open_options(own.as_ref()))
                .unwrap();
            assert!(path.is_file());
        }
    });
}

#[test]
fn a_new_database_file_outside_the_apps_data_folder_is_refused() {
    let app = App::new();
    let outside = App::data_home().join(format!("{}-outside.vdbx", app.id));

    let refused = DatabaseCreation::Plain
        .create_with_options(&outside, &app.options())
        .unwrap_err();

    assert_eq!(refused.code(), App::REFUSED, "{refused}");
    assert!(!outside.exists(), "a refused database is never created");
}

#[test]
fn a_pack_writes_its_database_in_the_apps_data_folder() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let root = App::filled(folder, own);
        let out = |name: &str| folder.join(name);
        let admin = App::pinned(folder);
        root.pack_database(&out("plain.vdbx")).unwrap();
        root.pack_encrypted_database(&out("encrypted.vdbx"), &shared_key("a"))
            .unwrap();
        root.pack_sealed_database(&out("sealed.vdbx"), None)
            .unwrap();
        let access = (RecordAccessMigration::Refuse, &[][..]);
        root.pack_protected_database(&out("protected.vdbx"), &admin, access)
            .unwrap();
        for name in ["plain", "encrypted", "sealed", "protected"] {
            assert!(out(&format!("{name}.vdbx")).is_file(), "{name}");
        }
    });
}

#[test]
fn a_pack_outside_the_apps_data_folder_is_refused() {
    let app = App::new();
    let root = App::filled(&app.folder, Some(app.placement()));
    let outside = App::data_home().join(format!("{}-outside.vdbx", app.id));

    let refused = root.pack_database(&outside).unwrap_err();

    assert_eq!(refused.code().as_str(), App::REFUSED, "{refused}");
    assert!(!outside.exists(), "a refused database is never created");
}

#[test]
fn a_sealed_pack_of_a_protected_database_is_written_in_the_apps_data_folder() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let admin = App::pinned(folder);
        let creation = DatabaseCreation::Protected(App::saved_identity(folder));
        let root = App::database(folder, &creation, own, |options| {
            options.with_identity(admin.clone())
        });
        let out = folder.join("sealed.vdbx");

        root.pack_sealed_database(&out, None).unwrap();

        assert!(out.is_file());
    });
}

#[test]
fn a_database_in_the_apps_data_folder_gets_another_key() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let (old, new) = (shared_key("a"), shared_key("b"));
        let creation = DatabaseCreation::Encrypted(old.clone());
        let root = App::database(folder, &creation, own.clone(), |options| {
            options.with_database_key(old.clone())
        });

        root.rekey_database(DatabaseRekey::Rotate(&new)).unwrap();

        let path = folder.join("store.vdbx");
        let options = App::open_options(own.as_ref()).with_database_key(new);
        let root = Root::open(&path, options).unwrap();
        let record = root.collection("records").get(App::RECORD).unwrap();
        assert_eq!(record, Some(fields(&json!({"n": 1}))));
        root.close().unwrap();
    });
}

#[test]
fn a_protected_database_in_the_apps_data_folder_gets_fresh_keys() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let admin = App::pinned(folder);
        let creation = DatabaseCreation::Protected(App::saved_identity(folder));
        let root = App::database(folder, &creation, own, |options| {
            options.with_identity(admin.clone())
        });

        let report = root
            .rekey_protected_database(None, &UnchangedDocuments)
            .unwrap();

        assert_eq!(report.collections.len(), 1);
    });
}

#[test]
fn a_salvage_writes_its_folder_in_the_apps_data_folder() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let plain = DatabaseCreation::Plain;
        let root = App::database(folder, &plain, own.clone(), |options| options);
        let out = folder.join("salvaged");

        root.salvage_database(&out).unwrap();

        let root = Root::open(&out, App::open_options(own.as_ref())).unwrap();
        let record = root.collection("records").get(App::RECORD).unwrap();
        assert_eq!(record, Some(fields(&json!({"n": 1}))));
        root.close().unwrap();
    });
}

#[test]
fn a_collection_salvage_and_an_export_write_in_the_apps_data_folder() {
    let app = App::new();
    app.under_each_setting(|folder, own| {
        let root = App::segmented(folder, own);

        let salvaged = root
            .salvage_collection("records", &folder.join("salvaged"))
            .unwrap();
        let exported = root
            .export_collection("records", &folder.join("exported"))
            .unwrap();

        assert_eq!(salvaged.recovered, 1);
        assert_eq!(exported.documents, 1);
    });
}

#[test]
fn a_refused_output_folder_is_never_created() {
    let app = App::new();
    let own = Some(app.placement());
    let root = App::segmented(&app.folder, own.clone());
    let plain = DatabaseCreation::Plain;
    let database = App::database(&app.folder, &plain, own, |options| options);
    let outside = App::data_home().join(format!("{}-outside", app.id));
    let out = |operation: &str| outside.join(operation);

    let refusals = [
        database.salvage_database(&out("salvage")).unwrap_err(),
        database.unpack_database(&out("unpack")).unwrap_err(),
        root.salvage_collection("records", &out("salvage-collection"))
            .unwrap_err(),
        root.export_collection("records", &out("export"))
            .unwrap_err(),
    ];
    let left: Vec<_> = fs::read_dir(&outside)
        .into_iter()
        .flatten()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    let parent_left = outside.exists();
    let _ = fs::remove_dir_all(&outside);

    for refused in refusals {
        assert_eq!(refused.code().as_str(), App::REFUSED, "{refused}");
    }
    assert!(left.is_empty(), "refused folders were created: {left:?}");
    assert!(!parent_left, "the parent of a refused folder was created");
}

#[test]
fn a_refused_output_folder_that_exists_is_kept() {
    let app = App::new();
    let plain = DatabaseCreation::Plain;
    let own = Some(app.placement());
    let database = App::database(&app.folder, &plain, own, |options| options);
    let outside = App::data_home().join(format!("{}-outside", app.id));
    fs::create_dir(&outside).unwrap();

    let refused = database.salvage_database(&outside).unwrap_err();
    let kept = fs::remove_dir(&outside).is_ok();

    assert_eq!(refused.code().as_str(), App::REFUSED, "{refused}");
    assert!(kept, "the folder is still there and empty");
}
