//! A writer process waits for a writer of the same collection that is
//! inside a slow disk sync, a checkpoint or a log flush, instead of failing
//! with `EBUSY` (ADR 0016 section 7). The sync is held at a failpoint until
//! the test releases it, as a slow disk would hold it. A writer that holds
//! the writer byte outside a sync ends the wait with `EBUSY` after the
//! busy timeout and the sync byte's probes; one that dies lets the waiter
//! in.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use super::{ContainerMedium, put_into};
use crate::byte_range_lock::{SYNC_PROBE_GAP, SYNC_PROBES, SYNC_WAIT_FACTOR};
use crate::{
    CollectionKind, ContainerFile, ContainerLeaseTiming, ContainerWriteOptions, FilesystemInfo,
    NativeRoot, NativeStorageErrorCode, NativeWriteRoot,
};

const ROLE: &str = "BYCKR_SYNC_WAIT_ROLE";
const ROOT: &str = "BYCKR_SYNC_WAIT_ROOT";
const CHILD_TEST: &str = "segments::container_medium::tests::sync_wait::a_child_process";
/// Inside a checkpoint, under the sync byte.
const CHECKPOINT: &str = "after-checkpoint-flush";
/// Inside a log flush, under the sync byte.
const LOG_SYNC: &str = "before-log-sync";
/// Right after a log flush, under the writer byte but not the sync byte.
const AFTER_LOG_SYNC: &str = "after-log-sync";
const BUSY_TIMEOUT: Duration = Duration::from_millis(300);
/// How long a sync is held: several busy timeouts.
const HOLD: Duration = Duration::from_millis(1_500);
const WAIT: Duration = Duration::from_mins(1);
/// The most documents the child puts before its checkpoint must have run.
const MOST_PUTS: usize = 3_000;

/// A `.vdbx` database holding the collection `items`, in its own folder.
struct Database(PathBuf);

impl Database {
    fn create() -> Self {
        let folder = byckr_test_support::TestFolder::path()
            .join(crate::write::unique_name("vdbx-sync-wait"));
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

/// The child process: put documents until one put reaches the failpoint
/// its parent named, which holds it until the parent releases it.
#[test]
fn a_child_process() {
    let Ok(failpoint) = std::env::var(ROLE) else {
        return;
    };
    let database = PathBuf::from(std::env::var(ROOT).unwrap());
    set_options();
    let writer = NativeWriteRoot::open(&database).unwrap();
    let held = held_file(database.parent().unwrap(), &failpoint);
    let reached = (0..MOST_PUTS).any(|number| {
        put_into(&writer, "items", number).unwrap();
        held.exists()
    });
    assert!(reached, "{failpoint} not reached after {MOST_PUTS} puts");
}

#[test]
fn a_writer_waits_for_a_writer_inside_a_slow_checkpoint() {
    let Some((waited, outcome)) = wait_for_a_released_hold(CHECKPOINT) else {
        return;
    };
    assert!(outcome.is_ok(), "after {waited:?}: {outcome:?}");
    assert!(waited >= BUSY_TIMEOUT, "{waited:?}");
}

#[test]
fn a_writer_waits_for_a_writer_inside_a_slow_log_sync() {
    let Some((waited, outcome)) = wait_for_a_released_hold(LOG_SYNC) else {
        return;
    };
    assert!(outcome.is_ok(), "after {waited:?}: {outcome:?}");
    assert!(waited >= BUSY_TIMEOUT, "{waited:?}");
}

#[test]
fn a_checkpoint_that_never_ends_still_ends_the_wait_with_ebusy() {
    let Some((waited, text)) = wait_for_an_endless_hold(CHECKPOINT) else {
        return;
    };
    let ceiling = BUSY_TIMEOUT * SYNC_WAIT_FACTOR;
    assert!(reported_wait(&text) >= ceiling, "{text}");
    assert!(waited >= ceiling, "{waited:?}");
}

#[test]
fn a_writer_held_outside_a_sync_ends_the_wait_with_ebusy_after_its_probes() {
    let Some((waited, text)) = wait_for_an_endless_hold(AFTER_LOG_SYNC) else {
        return;
    };
    let probes = BUSY_TIMEOUT + SYNC_PROBE_GAP * SYNC_PROBES;
    assert!(reported_wait(&text) >= probes, "{text}");
    assert!(
        reported_wait(&text) < BUSY_TIMEOUT * SYNC_WAIT_FACTOR,
        "{text}"
    );
    assert!(waited < BUSY_TIMEOUT * SYNC_WAIT_FACTOR, "{waited:?}");
}

#[test]
fn a_writer_whose_holder_dies_inside_a_sync_takes_the_writer_byte() {
    let database = Database::create();
    if !locks_qualified(&database.path()) {
        return;
    }
    let mut child = spawn(&database, LOG_SYNC);
    wait_until_held(&database.0, LOG_SYNC, &mut child);
    let killer = std::thread::spawn(move || {
        std::thread::sleep(BUSY_TIMEOUT * 2);
        child.kill().unwrap();
        child.wait().unwrap();
    });
    set_options();
    let writer = NativeWriteRoot::open(database.path()).unwrap();
    let started = Instant::now();
    let outcome = put_into(&writer, "items", 9_000);
    let waited = started.elapsed();
    killer.join().unwrap();
    assert!(outcome.is_ok(), "after {waited:?}: {outcome:?}");
    assert!(waited < BUSY_TIMEOUT * SYNC_WAIT_FACTOR, "{waited:?}");
}

/// Hold a child writer at `failpoint`, release it after [`HOLD`], and put
/// a document meanwhile: how long the put waited and what it gave.
/// `None` where byte-range locks are not qualified.
fn wait_for_a_released_hold(
    failpoint: &str,
) -> Option<(Duration, Result<(), crate::NativeStorageError>)> {
    let database = Database::create();
    if !locks_qualified(&database.path()) {
        return None;
    }
    let mut child = spawn(&database, failpoint);
    wait_until_held(&database.0, failpoint, &mut child);
    set_options();
    let writer = NativeWriteRoot::open(database.path()).unwrap();
    let release = database.0.join(format!("{failpoint}.release"));
    let releaser = std::thread::spawn(move || {
        std::thread::sleep(HOLD);
        std::fs::write(release, b"").unwrap();
    });
    let started = Instant::now();
    let outcome = put_into(&writer, "items", 9_000).map(drop);
    let waited = started.elapsed();
    releaser.join().unwrap();
    passed(child);
    Some((waited, outcome))
}

/// Hold a child writer at `failpoint` until a put of this process fails,
/// then release it: how long the put waited and its `EBUSY` text, which
/// names the writer byte. `None` where byte-range locks are not qualified.
fn wait_for_an_endless_hold(failpoint: &str) -> Option<(Duration, String)> {
    let database = Database::create();
    if !locks_qualified(&database.path()) {
        return None;
    }
    let mut child = spawn(&database, failpoint);
    wait_until_held(&database.0, failpoint, &mut child);
    set_options();
    let writer = NativeWriteRoot::open(database.path()).unwrap();
    let started = Instant::now();
    let outcome = put_into(&writer, "items", 9_000);
    let waited = started.elapsed();
    std::fs::write(database.0.join(format!("{failpoint}.release")), b"").unwrap();
    passed(child);
    let error = outcome.expect_err("the hold never ended");
    let text = error.to_string();
    assert_eq!(error.code(), NativeStorageErrorCode::RootLocked, "{text}");
    assert!(text.contains("lock byte writer 0"), "{text}");
    Some((waited, text))
}

/// The wait an `EBUSY` text reports, as in "after a wait of 3.6s" or
/// "after a wait of 553.2ms".
fn reported_wait(text: &str) -> Duration {
    let after = text.split("after a wait of ").nth(1).unwrap();
    let number = after.split(' ').next().unwrap();
    let (value, unit) = number.strip_suffix("ms").map_or_else(
        || (number.strip_suffix('s').unwrap(), 1.0),
        |value| (value, 1e-3),
    );
    Duration::from_secs_f64(value.parse::<f64>().unwrap() * unit)
}

fn set_options() {
    ContainerMedium::set_write_options(ContainerWriteOptions {
        busy_timeout: BUSY_TIMEOUT,
        exclusive: false,
        lease_timing: ContainerLeaseTiming::default(),
    });
}

fn held_file(root: &Path, failpoint: &str) -> PathBuf {
    root.join(format!("{failpoint}.held"))
}

fn locks_qualified(database: &Path) -> bool {
    let file = std::fs::File::open(database).unwrap();
    let filesystem = FilesystemInfo::of(&file).unwrap();
    if !filesystem.byte_range_locks_qualified() {
        eprintln!("skipped: byte-range locks are not qualified on {filesystem:?}");
    }
    filesystem.byte_range_locks_qualified()
}

fn spawn(database: &Database, failpoint: &str) -> Child {
    Command::new(std::env::current_exe().unwrap())
        .args(["--exact", CHILD_TEST, "--nocapture", "--test-threads=1"])
        .env(ROLE, failpoint)
        .env(ROOT, database.path())
        .env("YCKR_RUST_FAILPOINT", failpoint)
        .env("YCKR_RUST_FAILPOINT_ACTION", "hold")
        .env("YCKR_RUST_FAILPOINT_HOLD", &database.0)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}

/// Wait until the child is held at `failpoint`, or fail when it stops
/// first.
fn wait_until_held(root: &Path, failpoint: &str, child: &mut Child) {
    let held = held_file(root, failpoint);
    let deadline = Instant::now() + WAIT;
    while !held.exists() {
        if let Some(status) = child.try_wait().unwrap() {
            let mut output = String::new();
            let stdout = child.stdout.take().unwrap();
            let stderr = child.stderr.take().unwrap();
            std::io::Read::read_to_string(&mut { stdout }, &mut output).unwrap();
            std::io::Read::read_to_string(&mut { stderr }, &mut output).unwrap();
            panic!("the child stopped ({status}):\n{output}");
        }
        assert!(Instant::now() < deadline, "{failpoint} was never held");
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
