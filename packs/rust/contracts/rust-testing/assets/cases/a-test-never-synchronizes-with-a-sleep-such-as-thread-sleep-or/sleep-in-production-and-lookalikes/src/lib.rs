//! A worker that reports when it is done.

use std::sync::mpsc::{channel, Receiver};
use std::thread;

/// Start a worker that sends the sum of `numbers`.
pub fn spawn_sum(numbers: Vec<u64>) -> Receiver<u64> {
    let (sender, receiver) = channel();
    thread::spawn(move || {
        sender.send(numbers.iter().sum()).unwrap();
    });
    receiver
}

/// Run `attempt` until it succeeds, waiting `wait` between tries.
pub fn retry<T>(wait: std::time::Duration, mut attempt: impl FnMut() -> Option<T>) -> T {
    loop {
        if let Some(done) = attempt() {
            return done;
        }
        thread::sleep(wait);
    }
}
