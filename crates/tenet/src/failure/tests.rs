//! Tenet's own failures and the panic message.

use tenet_contracts::Problem;

use super::{build_document_failure, render_panic_message};

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn a_panic_prints_one_message_with_no_backtrace() {
    let message = render_panic_message(
        "index out of bounds\nstack backtrace:\n  0: main",
        " at src/x.rs:3",
    );
    assert!(message.starts_with("error  Tenet stopped on an internal error at src/x.rs:3"));
    assert!(message.contains(": index out of bounds\n"), "{message:?}");

    for raw in ["backtrace", "RUST_BACKTRACE", "panicked", "0: main"] {
        assert!(!message.contains(raw), "{raw:?}: {message:?}");
    }

    let headlines = message
        .lines()
        .filter(|line| line.starts_with("error"))
        .count();
    assert_eq!(headlines, 1, "{message:?}");
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn a_document_problem_keeps_its_location_and_help() {
    let located = build_document_failure(
        Problem::new("tenet.toml", "unknown key".to_owned()).with_location(4, Some(2)),
    );
    let document = located.document.unwrap();
    assert_eq!(
        (document.path.as_str(), document.line, document.column),
        ("tenet.toml", 4, Some(2))
    );
    assert_eq!(
        located.help.as_deref(),
        Some("Fix the file, then run the command again.")
    );
    let unlocated = build_document_failure(Problem::new("tenet.toml", "unreadable".to_owned()));
    assert!(unlocated.document.is_none());
    assert_eq!(unlocated.message, "tenet.toml: unreadable");
}
