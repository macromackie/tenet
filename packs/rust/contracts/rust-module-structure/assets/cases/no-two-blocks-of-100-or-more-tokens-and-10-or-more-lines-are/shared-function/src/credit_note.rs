//! Credit notes.

use crate::report::report;

/// The report of a credit note.
pub fn credit_note_report(lines: &[(String, u64, u64)]) -> Vec<String> {
    report(lines, 0)
}
