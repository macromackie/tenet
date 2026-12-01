use std::thread::sleep as pause;
use std::time::Duration;

use worker::spawn_sum;

fn settle() {
    pause(Duration::from_millis(50));
}

#[test]
fn worker_reports_the_sum() {
    let receiver = spawn_sum(vec![1, 2, 3]);
    settle();
    assert_eq!(receiver.try_recv(), Ok(6));
}
