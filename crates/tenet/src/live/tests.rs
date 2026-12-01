//! The live progress line.

use super::LiveLine;

/// Covers `report: text-that-came-from-a-model-a-script-or-a-file-is-stripped-of`.
#[test]
fn progress_text_is_stripped_and_fits_the_width() {
    let mut written = Vec::new();
    let mut line = LiveLine::new(&mut written, true, 12);
    line.show("ab\u{1b}[31mc\u{202e}d\u{7}e\u{1b}]8;;http://x\u{7}fghijklmnop");
    line.clear();
    let text = String::from_utf8(written).unwrap();
    assert_eq!(text, "\r\u{1b}[2Kabcdefghijk\r\u{1b}[2K");
}

/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn a_disabled_line_draws_nothing() {
    let mut written = Vec::new();
    let mut line = LiveLine::new(&mut written, false, 80);
    line.show("checking");
    line.clear();
    assert!(written.is_empty());
}
