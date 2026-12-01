use std::time::Duration;

use worker::spawn_sum;

#[test]
fn worker_reports_the_sum() {
    let receiver = spawn_sum(vec![1, 2, 3]);
    std::thread::sleep(Duration::from_millis(50));
    assert_eq!(receiver.try_recv(), Ok(6));
}
