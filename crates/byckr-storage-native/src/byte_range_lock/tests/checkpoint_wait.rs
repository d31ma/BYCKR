//! A writer waiting for a collection's writer byte keeps waiting while the
//! holder runs a checkpoint, and only that long (ADR 0016 section 7).

use super::super::{
    ByteRangeLockFile, CHECKPOINT_WAIT_FACTOR, COLLECTION_CHECKPOINT_START, LOCK_RANGE_START,
    LockByte, LockMode,
};
use super::database;
use std::io::ErrorKind;
use std::thread;
use std::time::{Duration, Instant};

const TIMEOUT: Duration = Duration::from_millis(100);
const BLOCK: u32 = 3;

#[test]
fn checkpoint_bytes_sit_past_every_compactor_byte() {
    assert_eq!(
        LockByte::collection_checkpoint(0).offset(),
        LOCK_RANGE_START + COLLECTION_CHECKPOINT_START
    );
    assert!(
        LockByte::collection_checkpoint(0).offset()
            > LockByte::collection_compactor(u32::MAX).offset()
    );
    assert!(
        LockByte::collection_checkpoint(u32::MAX).turn(3).offset() < 1 << 63,
        "the last turn byte still fits a signed 64-bit offset"
    );
    assert!(
        LockByte::collection_checkpoint(u32::MAX).offset()
            < LockByte::collection_writer(0).turn(1).offset(),
        "every checkpoint byte sits below every turn byte"
    );
    assert_eq!(
        LockByte::collection_checkpoint(7).to_string(),
        "checkpoint 7"
    );
}

#[test]
fn a_waiter_keeps_waiting_while_the_holder_checkpoints() {
    let (_dir, path) = database("brl-checkpoint-wait");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let checkpoint = holder
        .try_lock(LockByte::collection_checkpoint(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let releaser = thread::spawn(move || {
        thread::sleep(TIMEOUT * 4);
        drop(checkpoint);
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
fn a_checkpoint_that_never_ends_still_ends_the_wait() {
    let (_dir, path) = database("brl-checkpoint-ceiling");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let _writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let _checkpoint = holder
        .try_lock(LockByte::collection_checkpoint(BLOCK), LockMode::Exclusive)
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
    assert!(waited >= timeout * CHECKPOINT_WAIT_FACTOR, "{waited:?}");
    assert!(waited < Duration::from_secs(10), "{waited:?}");
}

#[test]
fn a_held_writer_byte_without_a_checkpoint_times_out_on_time() {
    let (_dir, path) = database("brl-checkpoint-none");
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
    assert!(waited < TIMEOUT * CHECKPOINT_WAIT_FACTOR, "{waited:?}");
}

#[test]
fn probes_of_two_waiters_neither_extend_each_other_nor_stay_held() {
    let (_dir, path) = database("brl-checkpoint-probes");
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
        assert!(waited < TIMEOUT * CHECKPOINT_WAIT_FACTOR, "{waited:?}");
    }
    let checkpoint = holder.try_lock(LockByte::collection_checkpoint(BLOCK), LockMode::Exclusive);
    assert!(
        checkpoint.expect("lock").is_some(),
        "a probe left the byte held"
    );
}

#[test]
fn a_probe_holding_the_checkpoint_byte_does_not_keep_the_holder_from_it() {
    let (_dir, path) = database("brl-checkpoint-probe-holder");
    let probe = ByteRangeLockFile::open(&path)
        .expect("open")
        .try_lock(LockByte::collection_checkpoint(BLOCK), LockMode::Shared)
        .expect("lock")
        .expect("free");
    let releaser = thread::spawn(move || {
        thread::sleep(Duration::from_millis(5));
        drop(probe);
    });
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let checkpoint = holder.lock(
        LockByte::collection_checkpoint(BLOCK),
        LockMode::Exclusive,
        TIMEOUT,
    );
    releaser.join().expect("releaser");
    assert!(checkpoint.is_ok(), "{checkpoint:?}");
}

#[test]
fn a_checkpoint_of_another_collection_does_not_extend_the_wait() {
    let (_dir, path) = database("brl-checkpoint-other");
    let holder = ByteRangeLockFile::open(&path).expect("open");
    let _writer = holder
        .try_lock(LockByte::collection_writer(BLOCK), LockMode::Exclusive)
        .expect("lock")
        .expect("free");
    let _checkpoint = holder
        .try_lock(
            LockByte::collection_checkpoint(BLOCK + 1),
            LockMode::Exclusive,
        )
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
    assert!(waited < TIMEOUT * CHECKPOINT_WAIT_FACTOR, "{waited:?}");
}
