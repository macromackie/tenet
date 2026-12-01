//! The prompt loop of `tenet review`, with typed keys and a captured prompt stream.

use std::path::PathBuf;

use tenet_engine::Cancel;
use tenet_report::Terminal;
use tokio::runtime::Builder;

use super::{Walk, walk};
use crate::{
    double::{DoubleOpen, Typed, build_failed_report, build_questions_report},
    environment::Environment,
    operations::{Open as _, Opening},
};

/// What a walk returned and prompted, and what the double was asked.
#[derive(Debug)]
struct Walked {
    calls: Vec<String>,
    is_interrupted: bool,
    prompted: String,
    report: tenet_report::Report,
}

const PROMPT: Terminal = Terminal {
    is_color_allowed: false,
    is_terminal: true,
    is_utf8: true,
    width: 80,
};

fn walk_with(listed: tenet_report::Report, only: Option<&str>, keys: &str) -> Walked {
    let mut opener = DoubleOpen::default();
    let _prior = opener.script.reports.insert("questions", listed);
    let environment = Environment::default();
    let start = PathBuf::from("/nowhere");
    let opening = Opening {
        budget: None,
        environment: &environment,
        is_attended: true,
        is_private: false,
        person: None,
        start: &start,
        today: "2026-11-30",
    };
    let mut operations = opener.open(&opening);
    let mut typed = Typed(keys.chars().collect());
    let mut prompt = Vec::new();
    let mut prompts = Walk {
        keys: &mut typed,
        prompt: &mut prompt,
        terminal: PROMPT,
    };
    let (report, interrupted) = Builder::new_current_thread()
        .build()
        .unwrap()
        .block_on(walk(&mut operations, only, &mut prompts, &Cancel::new()))
        .unwrap();
    Walked {
        calls: opener.log.borrow().calls.clone(),
        is_interrupted: interrupted,
        prompted: String::from_utf8(prompt).unwrap(),
        report,
    }
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn each_question_takes_one_key_and_skip_stores_nothing() {
    let walked = walk_with(
        build_questions_report(&["q-1", "q-2", "q-3"]),
        None,
        "y\ns\nn\n",
    );
    assert_eq!(
        walked.calls,
        vec!["questions", "answer q-1 y", "answer q-3 n"]
    );
    assert!(!walked.is_interrupted);
    let whats: Vec<&str> = walked
        .report
        .changes
        .iter()
        .map(|change| change.what.as_str())
        .collect();
    assert_eq!(whats, vec!["answered q-1 with y", "answered q-3 with n"]);
    assert!(
        walked.prompted.contains("1 of 3   q-1   y, n, s: y"),
        "{:?}",
        walked.prompted
    );
    assert!(
        walked.prompted.contains("3 of 3   q-3   y, n, s: n"),
        "{:?}",
        walked.prompted
    );
    assert!(
        walked.prompted.contains("Question q-2."),
        "{:?}",
        walked.prompted
    );
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn a_key_that_is_not_offered_asks_again() {
    let walked = walk_with(build_questions_report(&["q-1"]), None, "xy");
    assert_eq!(walked.calls, vec!["questions", "answer q-1 y"]);
    assert!(
        walked.prompted.contains("Press one of y, n, s."),
        "{:?}",
        walked.prompted
    );
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn the_end_of_input_leaves_the_rest_open() {
    let walked = walk_with(build_questions_report(&["q-1", "q-2"]), None, "y");
    assert_eq!(walked.calls, vec!["questions", "answer q-1 y"]);
    let unanswered = walk_with(build_questions_report(&["q-1"]), None, "");
    assert_eq!(unanswered.report.questions.len(), 1);
}

/// Covers `commands: a-cancelled-command-stops-its-worker-keeps-what-was-finished-and`.
#[test]
fn ctrl_c_stops_the_walk_and_keeps_the_answers() {
    let walked = walk_with(build_questions_report(&["q-1", "q-2"]), None, "y\u{3}");
    assert!(walked.is_interrupted);
    assert_eq!(walked.calls, vec!["questions", "answer q-1 y"]);
    assert_eq!(walked.report.changes.len(), 1);
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn a_question_id_walks_only_that_question() {
    let walked = walk_with(build_questions_report(&["q-1", "q-2"]), Some("q-2"), "n");
    assert_eq!(walked.calls, vec!["questions", "answer q-2 n"]);
    assert!(
        !walked.prompted.contains("Question q-1."),
        "{:?}",
        walked.prompted
    );
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn a_failed_list_is_returned_without_a_prompt() {
    let walked = walk_with(
        build_failed_report(tenet_report::Command::Review, "document"),
        None,
        "y",
    );
    assert!(walked.report.failure.is_some());
    assert_eq!(walked.prompted, "");
}
