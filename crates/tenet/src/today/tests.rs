//! Today's date.

use core::time::Duration;
use std::time::UNIX_EPOCH;

use super::format_date;

fn on(days: u64) -> String {
    let seconds = days
        .checked_mul(86_400)
        .and_then(|start| start.checked_add(3_600));
    format_date(
        UNIX_EPOCH
            .checked_add(Duration::from_secs(seconds.unwrap()))
            .unwrap(),
    )
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn the_date_is_the_utc_calendar_day() {
    assert_eq!(on(0), "1970-01-01");
    assert_eq!(on(11_016), "2000-02-29");
    assert_eq!(on(20_088), "2024-12-31");
    assert_eq!(on(20_787), "2026-11-30");
}
