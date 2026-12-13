//! A writer waiting for a collection's writer byte keeps waiting while the
//! holder is inside a disk sync, and only that long (ADR 0016 section 7).

use super::super::{
    ByteRangeLockFile, COLLECTION_SYNC_START, LOCK_RANGE_START, LockByte, LockMode, SYNC_PROBE_GAP,
    SYNC_PROBES, SYNC_WAIT_FACTOR,
};
use super::database;
use std::io::ErrorKind;
use std::thread;
use std::time::{Duration, Instant};

const TIMEOUT: Duration = Duration::from_millis(100);
const BLOCK: u32 = 3;

#[test]
fn sync_bytes_sit_past_every_compactor_byte() {
    assert_eq!(
        LockByte::collection_sync(0).offset(),
        LOCK_RANGE_START + COLLECTION_SYNC_START
    );
    assert!(
        LockByte::collection_sync(0).offset() > LockByte::collection_compactor(u32::MAX).offset()
    );
    assert!(
        LockByte::collection_sync(u32::MAX).turn(3).offset() < 1 << 63,
        "the last turn byte still fits a signed 64-bit offset"
    );
    assert!(
        LockByte::collection_sync(u32::MAX).offset()
            < LockByte::collection_writer(0).turn(1).offset(),
        "every sync byte sits below every turn byte"
    );
    assert_eq!(LockByte::collection_sync(7).to_string(), "sync 7");
}

#[test]
fn a_waiter_keeps_waiting_while_the_holder_syncs() {
    let (_dir, path) = database("brl-sync-wait");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let sync = holder
        .try_lock(LockByte::collection_sync(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let releaser = thread::spawn(move || {
        thread::sleep(TIMEOUT * 4);
        drop(sync);
        drop(writer);
    });
    let second = ByteRangeLockFile::open(&path).expect("open");
    let started = Instant::now();
    let guard = second.lock(
        LockByte::collection_writer(BLOCK),
        LockMode::Exclusive,
        TIMEOUT,
    );
    let waited = started.elapsed();
    releaser.join().expect("releaser");
    assert!(guard.is_ok(), "waited {waited:?}: {guard:?}");
    assert!(waited >= TIMEOUT * 4, "{waited:?}");
}

#[test]
fn a_sync_that_never_ends_still_ends_the_wait() {
    let (_dir, path) = database("brl-sync-ceiling");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let _writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let _sync = holder
        .try_lock(LockByte::collection_sync(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let timeout = Duration::from_millis(20);
    let started = Instant::now();
    let error = holder
        .lock(
            LockByte::collection_writer(BLOCK),
            LockMode::Exclusive,
            timeout,
        )
        .expect_err("held byte");
    let waited = started.elapsed();
    assert_eq!(error.kind(), ErrorKind::TimedOut);
    assert!(waited >= timeout * SYNC_WAIT_FACTOR, "{waited:?}");
    assert!(waited < Duration::from_secs(10), "{waited:?}");
}

#[test]
fn a_held_writer_byte_without_a_sync_times_out_after_its_probes() {
    let (_dir, path) = database("brl-sync-none");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let _writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let started = Instant::now();
    let error = holder
        .lock(
            LockByte::collection_writer(BLOCK),
            LockMode::Exclusive,
            TIMEOUT,
        )
        .expect_err("held byte");
    let waited = started.elapsed();
    assert_eq!(error.kind(), ErrorKind::TimedOut);
    assert!(
        waited >= TIMEOUT + SYNC_PROBE_GAP * SYNC_PROBES,
        "{waited:?}"
    );
    assert!(waited < TIMEOUT * SYNC_WAIT_FACTOR, "{waited:?}");
}

#[test]
fn a_waiter_whose_probe_falls_between_two_syncs_waits_for_the_second() {
    let (_dir, path) = database("brl-sync-between");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let syncer = thread::spawn(move || {
        thread::sleep(TIMEOUT + SYNC_PROBE_GAP * 2);
        let sync = holder
            .try_lock(LockByte::collection_sync(BLOCK), LockMode::Exclusive)
            .expect("lock")
            .expect("free");
        thread::sleep(TIMEOUT * 3);
        drop(sync);
        drop(writer);
    });
    let second = ByteRangeLockFile::open(&path).expect("open");
    let started = Instant::now();
    let guard = second.lock(
        LockByte::collection_writer(BLOCK),
        LockMode::Exclusive,
        TIMEOUT,
    );
    let waited = started.elapsed();
    syncer.join().expect("syncer");
    assert!(guard.is_ok(), "waited {waited:?}: {guard:?}");
    assert!(waited >= TIMEOUT * 3, "{waited:?}");
}

#[test]
fn a_waiter_takes_a_writer_byte_let_go_during_its_probes() {
    let (_dir, path) = database("brl-sync-let-go");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let releaser = thread::spawn(move || {
        thread::sleep(TIMEOUT + SYNC_PROBE_GAP * 2);
        drop(writer);
    });
    let second = ByteRangeLockFile::open(&path).expect("open");
    let guard = second.lock(
        LockByte::collection_writer(BLOCK),
        LockMode::Exclusive,
        TIMEOUT,
    );
    releaser.join().expect("releaser");
    assert!(guard.is_ok(), "{guard:?}");
}

#[test]
fn probes_of_two_waiters_neither_extend_each_other_nor_stay_held() {
    let (_dir, path) = database("brl-sync-probes");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let _writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let waiters: Vec<_> = (0..2)
        .map(|_| {
            let path = path.clone();
            thread::spawn(move || {
                let file = ByteRangeLockFile::open(&path).expect("open");
                let started = Instant::now();
                let outcome = file.lock(
                    LockByte::collection_writer(BLOCK),
                    LockMode::Exclusive,
                    TIMEOUT,
                );
                (outcome.map(drop), started.elapsed())
            })
        })
        .collect();
    for waiter in waiters {
        let (outcome, waited) = waiter.join().expect("waiter");
        assert_eq!(outcome.expect_err("held byte").kind(), ErrorKind::TimedOut);
        assert!(waited < TIMEOUT * SYNC_WAIT_FACTOR, "{waited:?}");
    }
    let sync = holder.try_lock(LockByte::collection_sync(BLOCK), LockMode::Exclusive);
    assert!(sync.expect("lock").is_some(), "a probe left the byte held");
}

#[test]
fn a_probe_holding_the_sync_byte_does_not_keep_the_holder_from_it() {
    let (_dir, path) = database("brl-sync-probe-holder");
    let probe = ByteRangeLockFile::open(&path)
        .expect("open")
        .try_lock(LockByte::collection_sync(BLOCK), LockMode::Shared)
        .expect("lock")
        .expect("free");
    let releaser = thread::spawn(move || {
        thread::sleep(Duration::from_millis(5));
        drop(probe);
    });
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let sync = holder.lock(
        LockByte::collection_sync(BLOCK),
        LockMode::Exclusive,
        TIMEOUT,
    );
    releaser.join().expect("releaser");
    assert!(sync.is_ok(), "{sync:?}");
}

#[test]
fn a_sync_of_another_collection_does_not_extend_the_wait() {
    let (_dir, path) = database("brl-sync-other");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let _writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let _sync = holder
        .try_lock(LockByte::collection_sync(BLOCK + 1), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let started = Instant::now();
    let error = holder
        .lock(
            LockByte::collection_writer(BLOCK),
            LockMode::Exclusive,
            TIMEOUT,
        )
        .expect_err("held byte");
    let waited = started.elapsed();
    assert_eq!(error.kind(), ErrorKind::TimedOut);
    assert!(waited < TIMEOUT * SYNC_WAIT_FACTOR, "{waited:?}");
}
