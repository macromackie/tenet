//! `tenet review` on a terminal: the open questions, one key per question.

#[cfg(test)]
mod tests;

use std::io;

use tenet_engine::{Cancel, Update};
use tenet_report::{QuestionReport, Report, Terminal, render_question};

use crate::{
    operations::Operations,
    output::{INTERRUPT_KEY, Keys, Stream},
};

/// The key that skips a question. Every question offers it, and it is not stored.
const SKIP_KEY: char = 's';

/// What the person chose for one question.
#[derive(Clone, Debug, Eq, PartialEq)]
enum Choice {
    /// Apply the option with this key.
    Answer(String),
    /// Stop the walk and keep what was answered: the person pressed Ctrl-C.
    Interrupt,
    /// Leave the question open.
    Skip,
    /// The input ended, so the questions left stay open.
    Stop,
}

/// Where the walk prompts and what it reads. `terminal` is how the questions are drawn on the
/// prompt stream.
#[derive(Debug)]
pub(crate) struct Walk<'io> {
    pub keys: &'io mut dyn Keys,
    pub prompt: &'io mut dyn Stream,
    pub terminal: Terminal,
}

/// Walk the open questions, or only the one with id `only`, and answer each with one key.
///
/// The questions and the prompts go to the walk's prompt stream. The result is the report of
/// the last answer, with the changes of every answer, or the list of questions when none was
/// answered, and whether the person interrupted. An answer whose re-examination `cancel`
/// stopped ends the walk as an interrupt.
#[expect(
    clippy::future_not_send,
    reason = "The walk runs on the binary's current-thread runtime, and its streams are not Send."
)]
pub(crate) async fn walk<Opened>(
    operations: &mut Opened,
    only: Option<&str>,
    walk: &mut Walk<'_>,
    cancel: &Cancel,
) -> io::Result<(Report, bool)>
where
    Opened: Operations,
{
    let listed = operations.list_questions();

    if listed.failure.is_some() {
        return Ok((listed, false));
    }

    let shown = Report {
        next: Vec::new(),
        questions: listed
            .questions
            .iter()
            .filter(|asked| only.is_none_or(|id| asked.question.id == id))
            .cloned()
            .collect(),
        ..listed.clone()
    };
    let mut answered: Option<Report> = None;
    let mut changes = Vec::new();

    for (index, asked) in shown.questions.iter().enumerate() {
        if let Some(card) = render_question(&shown, index, &walk.terminal) {
            walk.prompt.write_all(card.as_bytes())?;
        }

        let position = format!("{} of {}", index.saturating_add(1), shown.questions.len());

        match read_choice(walk, asked, &position)? {
            Choice::Answer(key) => {
                let mut quiet = |_update: Update| {};
                let report = operations
                    .answer(&asked.question.id, &key, &mut quiet, cancel)
                    .await;

                if report.failure.is_some() {
                    return Ok((report, false));
                }

                changes.extend(report.changes.iter().cloned());
                answered = Some(report);

                if cancel.is_cancelled() {
                    return Ok((finish(answered, changes, listed), true));
                }
            },
            Choice::Interrupt => return Ok((finish(answered, changes, listed), true)),
            Choice::Skip => {},
            Choice::Stop => break,
        }
    }

    Ok((finish(answered, changes, listed), false))
}

/// The report of a walk: the last answer's, with the changes of every answer.
fn finish(answered: Option<Report>, changes: Vec<tenet_report::Change>, listed: Report) -> Report {
    answered.map_or(listed, |last| Report { changes, ..last })
}

/// Prompt for one question until the person presses a key it offers.
fn read_choice(walk: &mut Walk<'_>, asked: &QuestionReport, position: &str) -> io::Result<Choice> {
    let mut offered: Vec<&str> = asked
        .question
        .options
        .iter()
        .map(|option| option.key.as_str())
        .collect();
    offered.push("s");
    let keys = offered.join(", ");

    loop {
        write!(walk.prompt, "{position}   {}   {keys}: ", asked.question.id)?;
        walk.prompt.flush()?;
        let Some(key) = read_visible_key(walk.keys)? else {
            writeln!(walk.prompt)?;

            return Ok(Choice::Stop);
        };

        if key == INTERRUPT_KEY {
            writeln!(walk.prompt)?;

            return Ok(Choice::Interrupt);
        }

        writeln!(walk.prompt, "{key}")?;

        if key == SKIP_KEY {
            return Ok(Choice::Skip);
        }

        let pressed = key.to_string();

        if offered.contains(&pressed.as_str()) {
            return Ok(Choice::Answer(pressed));
        }

        writeln!(walk.prompt, "  Press one of {keys}.")?;
    }
}

/// The next key that is not a line break or a space.
fn read_visible_key(keys: &mut dyn Keys) -> io::Result<Option<char>> {
    loop {
        match keys.read_key()? {
            Some(key) if key.is_whitespace() => {},
            other => return Ok(other),
        }
    }
}
