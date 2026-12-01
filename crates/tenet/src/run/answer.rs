//! `tenet review` within a run.

use tenet_engine::Cancel;
use tenet_report::Report;

use super::{Console, written::build_terminal};
use crate::{
    environment::Environment,
    failure::build_failure,
    live::LiveLine,
    operations::Operations,
    parser::Invocation,
    review::{Walk, walk},
};

/// `tenet review`: answer one question, walk them on a terminal, or list them.
#[expect(
    clippy::future_not_send,
    reason = "A run is one task on a current-thread runtime."
)]
pub(super) async fn review<Opened>(
    operations: &mut Opened,
    invocation: &Invocation,
    environment: &Environment,
    console: &mut Console<'_>,
    cancel: &Cancel,
) -> (Report, bool)
where
    Opened: Operations,
{
    let terminals = console.terminals;
    let interactive =
        terminals.is_stdin_terminal && terminals.is_stderr_terminal && !invocation.flags.use_json;
    let question = invocation.read_value("question");

    match (question, invocation.read_value("answer")) {
        (Some(id), Some(key)) => {
            let drawn = terminals.is_stderr_terminal && !environment.screen.is_dumb_terminal;
            let mut line = LiveLine::new(&mut *console.error, drawn, terminals.width);
            let answered = operations.answer(id, key, &mut line, cancel).await;
            line.clear();
            (answered, false)
        },
        (only, None) if interactive => {
            let mut prompts = Walk {
                keys: &mut *console.keys,
                prompt: &mut *console.error,
                terminal: build_terminal(
                    terminals.is_stderr_terminal,
                    terminals.width,
                    environment,
                ),
            };
            walk(operations, only, &mut prompts, cancel)
                .await
                .unwrap_or_else(|error| {
                    let message = format!("Tenet could not prompt on the terminal: {error}");
                    let help = "Answer one question with tenet review <question> <key>.";
                    with_failure(operations.list_questions(), "prompt", message, help)
                })
        },
        (Some(id), None) => {
            let message = format!("No answer was given for question {id}.");
            let help =
                "Answer it with tenet review <question> <key>, or run tenet review on a terminal.";
            with_failure(operations.list_questions(), "no_answer", message, help)
        },
        (None, _) => (operations.list_questions(), false),
    }
}

/// `listed` with Tenet's own failure, not interrupted.
fn with_failure(listed: Report, code: &str, message: String, help: &str) -> (Report, bool) {
    let problem = build_failure(code, message, help);
    (
        Report {
            failure: Some(problem),
            ..listed
        },
        false,
    )
}
