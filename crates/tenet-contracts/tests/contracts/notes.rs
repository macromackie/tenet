//! The keeper's `notes.md`: its three sections, appended answers and its size limit.

use std::fs;

use tenet_contracts::{
    NOTES_BYTES,
    answer_item,
    append_answer,
    check_notes,
    read_notes,
    write_notes,
};

const PATH: &str = ".contracts/refunds/assets/notes.md";

const ANSWER_ITEM: &str = "- 2026-12-01, @macromackie: Is it so? Answer: yes";

/// Covers `keepers: what-a-keeper-should-remember-goes-into-notes-md-which-is`.
#[test]
fn an_answer_item_is_one_line_with_the_date_who_the_question_and_the_answer() {
    assert_eq!(
        answer_item("2026-12-01", "@macromackie", "Is it\nso?", "yes"),
        ANSWER_ITEM
    );
}

/// Covers `keepers: what-a-keeper-should-remember-goes-into-notes-md-which-is`.
#[test]
fn an_answer_goes_at_the_end_of_answers_and_the_other_sections_keep_their_bytes() {
    assert_eq!(
        append_answer(PATH, None, ANSWER_ITEM).unwrap(),
        format!("## Answers\n\n{ANSWER_ITEM}\n")
    );
    let scope = "## Scope\n\nCents only.\n";
    assert_eq!(
        append_answer(PATH, Some(scope), ANSWER_ITEM).unwrap(),
        format!("{scope}\n## Answers\n\n{ANSWER_ITEM}\n")
    );
    let learned = "## Scope\n\nCents only.\n\n## Learned\n\n- Rounding lives in `round()`.\n";
    assert_eq!(
        append_answer(PATH, Some(learned), ANSWER_ITEM).unwrap(),
        format!(
            "## Scope\n\nCents only.\n\n## Answers\n\n{ANSWER_ITEM}\n\n## Learned\n\n- Rounding \
             lives in `round()`.\n"
        )
    );
    let answered = "## Answers\n\n- 2026-11-30, ada: Old? Answer: no\n\n## Learned\n\nFacts.\n";
    assert_eq!(
        append_answer(PATH, Some(answered), ANSWER_ITEM).unwrap(),
        format!(
            "## Answers\n\n- 2026-11-30, ada: Old? Answer: no\n{ANSWER_ITEM}\n\n## \
             Learned\n\nFacts.\n"
        )
    );
}

/// Covers `keepers: what-a-keeper-should-remember-goes-into-notes-md-which-is`.
#[test]
fn notes_have_only_their_three_sections_in_order_and_stay_within_16_kib() {
    check_notes(PATH, "## Scope\n\nA.\n\n## Answers\n\n## Learned\n\nB.\n").unwrap();
    check_notes(PATH, "Free text before any section.\n").unwrap();
    assert_eq!(
        check_notes(PATH, "## Learned\n\nB.\n\n## Scope\n\nA.\n")
            .unwrap_err()
            .line,
        Some(5)
    );
    assert_eq!(
        check_notes(PATH, "## Scope\n\n## Scope\n")
            .unwrap_err()
            .line,
        Some(3)
    );
    assert_eq!(check_notes(PATH, "## Ideas\n").unwrap_err().line, Some(1));
    let full = format!("## Learned\n\n{}\n", "x".repeat(NOTES_BYTES));
    assert!(
        check_notes(PATH, &full)
            .unwrap_err()
            .message
            .contains("16 KiB")
    );
    let near = format!("## Answers\n\n{}\n", "x".repeat(NOTES_BYTES - 20));
    assert!(
        append_answer(PATH, Some(&near), ANSWER_ITEM)
            .unwrap_err()
            .message
            .contains("16 KiB")
    );
}

/// Covers `keepers: what-a-keeper-should-remember-goes-into-notes-md-which-is`.
#[test]
fn notes_are_read_and_written_under_assets() {
    let root = tempfile::tempdir().unwrap();
    let directory = ".contracts/refunds";
    assert_eq!(read_notes(root.path(), directory).unwrap(), None);
    write_notes(root.path(), directory, "## Scope\n\nA.\n").unwrap();
    assert_eq!(
        fs::read_to_string(root.path().join(PATH)).unwrap(),
        "## Scope\n\nA.\n"
    );
    assert_eq!(
        read_notes(root.path(), directory).unwrap().as_deref(),
        Some("## Scope\n\nA.\n")
    );
    let problem = write_notes(root.path(), directory, "## Other\n").unwrap_err();
    assert_eq!(problem.path, PATH);
    fs::write(root.path().join(PATH), "## Other\n").unwrap();
    assert_eq!(
        read_notes(root.path(), directory).unwrap_err().line,
        Some(1)
    );
}
