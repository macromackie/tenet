//! Covers the `report` contract.
//!
//! Every screen has a golden file. One question card of `tenet review` is drawn as the full
//! `review` screen draws it.

use tenet_report::render_question;

use crate::{
    golden::{PLAIN, check, render_plain},
    screens::review_question,
};

/// Covers `report: every-screen-has-a-golden-file-and-a-test-fails-when-a-rendering`.
///
/// The first, middle and last card of three each match their golden file.
#[test]
fn each_question_card_matches_its_golden_file() {
    let report = review_question();

    for index in 0..3_usize {
        let card = render_question(&report, index, &PLAIN).unwrap();
        check(&format!("review-question-{}.txt", index + 1), &card);
    }
}

#[test]
fn a_question_past_the_last_has_no_card() {
    let report = review_question();
    assert_eq!(render_question(&report, 3, &PLAIN), None);
    assert_eq!(render_question(&report, usize::MAX, &PLAIN), None);
}

/// The full `review` screen is the cards one blank line apart, followed by the next command.
#[test]
fn the_review_screen_is_its_cards_in_order() {
    let report = review_question();
    let cards: Vec<String> = (0..3_usize)
        .map(|index| render_question(&report, index, &PLAIN).unwrap())
        .collect();
    let screen = render_plain(&report);
    assert!(
        screen.starts_with(&cards.join("\n")),
        "the review screen does not start with its cards:\n{screen:?}"
    );
}
