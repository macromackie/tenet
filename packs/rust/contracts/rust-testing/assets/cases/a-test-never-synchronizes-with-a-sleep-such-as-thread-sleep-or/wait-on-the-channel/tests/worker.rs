use std::time::Duration;

use worker::spawn_sum;

#[test]
fn worker_reports_the_sum() {
    let receiver = spawn_sum(vec![1, 2, 3]);
    assert_eq!(receiver.recv_timeout(Duration::from_secs(5)), Ok(6));
}
