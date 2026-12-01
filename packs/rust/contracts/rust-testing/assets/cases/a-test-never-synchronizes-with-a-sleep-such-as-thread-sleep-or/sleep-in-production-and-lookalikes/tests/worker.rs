use std::time::Duration;

use worker::{retry, spawn_sum};

struct FakeClock {
    ticks: u32,
}

fn sleep(clock: &mut FakeClock) {
    clock.ticks += 1;
}

#[test]
fn worker_reports_the_sum() {
    let receiver = spawn_sum(vec![1, 2, 3]);
    // No thread::sleep here: the receiver blocks until the value arrives.
    assert_eq!(receiver.recv_timeout(Duration::from_secs(5)), Ok(6));
}

#[test]
fn retry_returns_the_first_success() {
    let mut clock = FakeClock { ticks: 0 };
    sleep(&mut clock);
    let mut calls = 0;
    let value = retry(Duration::ZERO, || {
        calls += 1;
        (calls == 3).then_some("tokio::time::sleep")
    });
    assert_eq!((value, clock.ticks), ("tokio::time::sleep", 1));
}
