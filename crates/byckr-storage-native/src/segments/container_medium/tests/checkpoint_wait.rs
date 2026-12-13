//! A writer process waits for a writer of the same collection that is
//! inside a slow checkpoint, instead of failing with `EBUSY` (ADR 0016
//! section 7). The checkpoint is held at its failpoint until the test
//! releases it, as a slow disk would hold its flushes.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use super::{ContainerMedium, put_into};
use crate::byte_range_lock::CHECKPOINT_WAIT_FACTOR;
use crate::{
    CollectionKind, ContainerFile, ContainerLeaseTiming, ContainerWriteOptions, FilesystemInfo,
    NativeRoot, NativeStorageErrorCode, NativeWriteRoot,
};

const ROLE: &str = "BYCKR_CHECKPOINT_WAIT_ROLE";
const ROOT: &str = "BYCKR_CHECKPOINT_WAIT_ROOT";
const CHILD_TEST: &str = "segments::container_medium::tests::checkpoint_wait::a_child_process";
const FAILPOINT: &str = "after-checkpoint-flush";
const BUSY_TIMEOUT: Duration = Duration::from_millis(300);
/// How long the checkpoint is held: several busy timeouts.
const HOLD: Duration = Duration::from_millis(1_500);
const WAIT: Duration = Duration::from_mins(1);
/// The most documents the child puts before its checkpoint must have run.
const MOST_PUTS: usize = 3_000;

/// A `.vdbx` database holding the collection `items`, in its own folder.
struct Database(PathBuf);

impl Database {
    fn create() -> Self {
        let folder = byckr_test_support::TestFolder::path()
            .join(crate::write::unique_name("vdbx-checkpoint-wait"));
        std::fs::create_dir(&folder).unwrap();
        let database = Self(std::fs::canonicalize(folder).unwrap());
        ContainerFile::create(&database.path(), ContainerMedium::TEST_EXTENT_SHIFT).unwrap();
        NativeWriteRoot::open(database.path())
            .unwrap()
            .create_collection("items", CollectionKind::Document, None)
            .unwrap();
        NativeRoot::close_database(database.path()).unwrap();
        database
    }

    fn path(&self) -> PathBuf {
        self.0.join("db.vdbx")
    }
}

impl Drop for Database {
    fn drop(&mut self) {
        let _ = NativeRoot::close_database(self.path());
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// The child process: put documents until one put reaches a checkpoint,
/// which the failpoint holds until the parent releases it.
#[test]
fn a_child_process() {
    let Ok(role) = std::env::var(ROLE) else {
        return;
    };
    assert_eq!(role, "checkpoint");
    let database = PathBuf::from(std::env::var(ROOT).unwrap());
    set_options();
    let writer = NativeWriteRoot::open(&database).unwrap();
    let held = held_file(database.parent().unwrap());
    let reached = (0..MOST_PUTS).any(|number| {
        put_into(&writer, "items", number).unwrap();
        held.exists()
    });
    assert!(reached, "no checkpoint after {MOST_PUTS} puts");
}

#[test]
fn a_writer_waits_for_a_writer_inside_a_slow_checkpoint() {
    let database = Database::create();
    if !locks_qualified(&database.path()) {
        return;
    }
    let mut child = spawn(&database);
    wait_until_held(&database.0, &mut child);

    set_options();
    let writer = NativeWriteRoot::open(database.path()).unwrap();
    let release = database.0.join(format!("{FAILPOINT}.release"));
    let releaser = std::thread::spawn(move || {
        std::thread::sleep(HOLD);
        std::fs::write(release, b"").unwrap();
    });
    let started = Instant::now();
    let outcome = put_into(&writer, "items", 9_000);
    let waited = started.elapsed();
    releaser.join().unwrap();
    passed(child);
    assert!(outcome.is_ok(), "after {waited:?}: {outcome:?}");
    assert!(waited >= BUSY_TIMEOUT, "{waited:?}");
}

#[test]
fn a_checkpoint_that_never_ends_still_ends_the_wait_with_ebusy() {
    let database = Database::create();
    if !locks_qualified(&database.path()) {
        return;
    }
    let mut child = spawn(&database);
    wait_until_held(&database.0, &mut child);

    set_options();
    let writer = NativeWriteRoot::open(database.path()).unwrap();
    let started = Instant::now();
    let outcome = put_into(&writer, "items", 9_000);
    let waited = started.elapsed();
    std::fs::write(database.0.join(format!("{FAILPOINT}.release")), b"").unwrap();
    passed(child);
    let error = outcome.expect_err("the checkpoint never ended");
    let ceiling = BUSY_TIMEOUT * CHECKPOINT_WAIT_FACTOR;
    let text = error.to_string();
    assert_eq!(error.code(), NativeStorageErrorCode::RootLocked, "{text}");
    assert!(text.contains("lock byte writer 0"), "{text}");
    assert!(reported_wait(&text) >= ceiling, "{text}");
    assert!(waited >= ceiling, "{waited:?}");
}

/// The wait an `EBUSY` text reports, as in "after a wait of 3.6s".
fn reported_wait(text: &str) -> Duration {
    let after = text.split("after a wait of ").nth(1).unwrap();
    let number = after.split(' ').next().unwrap();
    let seconds = number.strip_suffix('s').unwrap();
    Duration::from_secs_f64(seconds.parse().unwrap())
}

fn set_options() {
    ContainerMedium::set_write_options(ContainerWriteOptions {
        busy_timeout: BUSY_TIMEOUT,
        exclusive: false,
        lease_timing: ContainerLeaseTiming::default(),
    });
}

fn held_file(root: &Path) -> PathBuf {
    root.join(format!("{FAILPOINT}.held"))
}

fn locks_qualified(database: &Path) -> bool {
    let file = std::fs::File::open(database).unwrap();
    let filesystem = FilesystemInfo::of(&file).unwrap();
    if !filesystem.byte_range_locks_qualified() {
        eprintln!("skipped: byte-range locks are not qualified on {filesystem:?}");
    }
    filesystem.byte_range_locks_qualified()
}

fn spawn(database: &Database) -> Child {
    Command::new(std::env::current_exe().unwrap())
        .args(["--exact", CHILD_TEST, "--nocapture", "--test-threads=1"])
        .env(ROLE, "checkpoint")
        .env(ROOT, database.path())
        .env("YCKR_RUST_FAILPOINT", FAILPOINT)
        .env("YCKR_RUST_FAILPOINT_ACTION", "hold")
        .env("YCKR_RUST_FAILPOINT_HOLD", &database.0)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}

/// Wait until the child's checkpoint is held, or fail when it stops first.
fn wait_until_held(root: &Path, child: &mut Child) {
    let held = held_file(root);
    let deadline = Instant::now() + WAIT;
    while !held.exists() {
        assert!(child.try_wait().unwrap().is_none(), "the child stopped");
        assert!(Instant::now() < deadline, "the checkpoint was never held");
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn passed(child: Child) {
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "child failed:\n{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}
