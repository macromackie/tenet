mod blocks;
mod card;
mod map;
mod paint;
mod patch;
mod snippet;
mod words;
mod work;

use core::fmt;

use tenet_contracts::{Reason, Source, State};

use self::{
    blocks::{draw_changes, draw_failure, draw_next, draw_notices, draw_summary},
    card::draw_clause,
    map::{draw_header, draw_rows, draw_splits},
    paint::{Paint, Tone},
    patch::draw_patch,
    words::{count, describe_state},
    work::{draw_answer, draw_funnel, draw_question, draw_questions},
};
use crate::{ClauseReport, Command, NoSources, Report, SourceLines};

/// The columns of the indent before prose.
const TEXT_INDENT_COLUMNS: usize = 2;

/// The narrowest width prose is wrapped to.
const MIN_TEXT_COLUMNS: usize = 40;
/// The widest width prose is wrapped to, so long lines stay easy to read.
const MAX_TEXT_COLUMNS: usize = 80;
/// The states whose clauses a report lists, in order. Clauses that hold are counted.
const UNSETTLED: [State; 2] = [State::Violated, State::Unverified];
/// The commands whose report ends without a summary line.
const UNSUMMARIZED: [Command; 3] = [Command::Ask, Command::Home, Command::Review];
/// What the home screen says Tenet would do when there is no contract yet.
const FIRST_RUN: [&str; 2] = [
    "  Tenet sorts this code into pieces, drafts a contract for each,",
    "  and examines a keeper on planted bugs before trusting its verdicts.",
];

/// What the terminal rendering may use.
///
/// Color is used only when the output is a terminal and
/// color is allowed, which is when `NO_COLOR` is unset. Without UTF-8, `|`, `-` and `^` replace
/// the box characters. `width` is the terminal's width in columns.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Terminal {
    pub is_color_allowed: bool,
    pub is_terminal: bool,
    pub is_utf8: bool,
    pub width: usize,
}

/// What every part of the terminal rendering draws with.
pub(crate) struct Draw<'sources> {
    paint: Paint,
    sources: &'sources dyn SourceLines,
    width: usize,
}

impl fmt::Debug for Draw<'_> {
    #[inline]
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Draw")
            .field("paint", &self.paint)
            .field("width", &self.width)
            .finish_non_exhaustive()
    }
}

impl<'sources> Draw<'sources> {
    /// The width prose is wrapped to, after its two-space indent.
    fn measure_text_width(&self) -> usize {
        self.width
            .clamp(MIN_TEXT_COLUMNS, MAX_TEXT_COLUMNS)
            .saturating_sub(TEXT_INDENT_COLUMNS)
    }

    pub(crate) fn new(terminal: &Terminal, sources: &'sources dyn SourceLines) -> Self {
        let color = terminal.is_terminal && terminal.is_color_allowed;
        Self {
            paint: Paint::new(color, terminal.is_utf8),
            sources,
            width: terminal.width,
        }
    }
}

/// The terminal rendering of a report. `sources` gives the lines of the files that findings and
/// document problems point at. The result ends with a newline.
#[inline]
#[must_use]
pub fn render_terminal(report: &Report, terminal: &Terminal, sources: &dyn SourceLines) -> String {
    let draw = Draw::new(terminal, sources);
    let mut blocks = match &report.failure {
        Some(failure) => vec![draw_failure(&draw, failure)],
        None => draw_command(&draw, report),
    };
    blocks.push(draw_next(&draw, report));
    join_blocks(blocks)
}

/// The card of the open question at `index`, counted from 0, as the `review` screen draws it.
///
/// The card holds the `N of M` header, the text and detail, the options and the skip key. It is
/// `None` when the report has no question at `index`. The result ends with a newline.
#[inline]
#[must_use]
pub fn render_question(report: &Report, index: usize, terminal: &Terminal) -> Option<String> {
    let question = report.questions.get(index)?;
    let draw = Draw::new(terminal, &NoSources);
    Some(join_blocks(draw_question(
        &draw,
        question,
        index,
        report.questions.len(),
    )))
}

/// The cards of the clauses in each of `states`, state by state.
///
/// Pack clauses that have no exam yet are counted on one line after the unverified cards instead
/// of a card each, since the pack ships their exam and no command of this project can give one.
pub(crate) fn draw_cards(draw: &Draw<'_>, report: &Report, states: &[State]) -> Vec<Vec<String>> {
    let mut blocks: Vec<Vec<String>> = states
        .iter()
        .copied()
        .flat_map(|state| {
            report.contracts.iter().flat_map(move |contract| {
                contract
                    .clauses
                    .iter()
                    .filter(move |clause| clause.state == state && !is_pack_unexamined(clause))
                    .map(move |clause| (contract, clause))
            })
        })
        .map(|(contract, clause)| draw_clause(draw, contract, clause))
        .collect();

    if states.contains(&State::Unverified) {
        blocks.extend(draw_pack_unexamined(draw, report));
    }

    blocks
}

/// A pack clause that is unverified because it has no exam yet.
fn is_pack_unexamined(clause: &ClauseReport) -> bool {
    clause.state == State::Unverified
        && clause.reason == Some(Reason::NotExamined)
        && matches!(clause.source, Source::Pack {})
}

/// One line for every pack clause with no exam yet, or nothing when there is none.
fn draw_pack_unexamined(draw: &Draw<'_>, report: &Report) -> Option<Vec<String>> {
    let contracts: Vec<usize> = report
        .contracts
        .iter()
        .map(|contract| {
            contract
                .clauses
                .iter()
                .filter(|clause| is_pack_unexamined(clause))
                .count()
        })
        .filter(|clauses| *clauses > 0)
        .collect();
    let clauses: usize = contracts.iter().sum();
    (clauses > 0).then(|| {
        vec![format!(
            "{}  {} in {} {} no exam yet. Their pack ships without one, so they are not checked.",
            draw.paint
                .mark(Tone::Unverified, describe_state(State::Unverified)),
            count(clauses, "pack clause", "pack clauses"),
            count(contracts.len(), "contract", "contracts"),
            if clauses == 1 { "has" } else { "have" },
        )]
    })
}

/// The map: the header line, what Tenet would do when there is no contract yet, and the rows.
fn draw_map(draw: &Draw<'_>, report: &Report) -> Vec<Vec<String>> {
    let mut blocks = vec![vec![draw_header(draw, report)]];

    if report.project.contracts == 0 && report.pieces.is_empty() {
        blocks.push(FIRST_RUN.iter().map(|line| (*line).to_owned()).collect());
    }

    blocks.push(draw_rows(draw, &report.pieces));
    blocks
}

/// The blocks particular to a command.
fn draw_body(draw: &Draw<'_>, report: &Report) -> Vec<Vec<String>> {
    match report.command {
        Command::Ask => {
            report
                .answer
                .as_ref()
                .map(|answer| draw_answer(draw, report, answer))
                .unwrap_or_default()
        },
        Command::Check => draw_cards(draw, report, &UNSETTLED),
        Command::Fix => {
            report
                .patch
                .as_ref()
                .map(|patch| draw_patch(draw, report, patch))
                .unwrap_or_default()
        },
        Command::Home => draw_map(draw, report),
        Command::Improve => {
            let funnel = report
                .funnel
                .as_ref()
                .map(|funnel| draw_funnel(draw, funnel, &report.summary));
            funnel
                .into_iter()
                .chain(draw_cards(draw, report, &UNSETTLED))
                .collect()
        },
        Command::Require => {
            draw_cards(
                draw,
                report,
                &[State::Violated, State::Unverified, State::Holds],
            )
        },
        Command::Review => draw_questions(draw, &report.questions),
        Command::Scan => {
            let mut blocks = draw_map(draw, report);
            blocks.extend(draw_splits(draw, &report.pieces));
            blocks.extend(draw_cards(draw, report, &UNSETTLED));
            blocks
        },
    }
}

fn draw_command(draw: &Draw<'_>, report: &Report) -> Vec<Vec<String>> {
    let mut blocks = draw_body(draw, report);
    blocks.push(draw_changes(draw, report));
    blocks.push(draw_notices(draw, report));

    if !UNSUMMARIZED.contains(&report.command) {
        blocks.push(vec![draw_summary(draw, report)]);
    }

    blocks
}

/// The blocks that hold a line, one blank line apart, each line without trailing spaces, and a
/// final newline.
pub(crate) fn join_blocks(blocks: Vec<Vec<String>>) -> String {
    let kept: Vec<String> = blocks
        .into_iter()
        .filter(|block| !block.is_empty())
        .map(|block| {
            block
                .iter()
                .map(|line| line.trim_end())
                .collect::<Vec<_>>()
                .join("\n")
        })
        .collect();
    let mut text = kept.join("\n\n");
    text.push('\n');
    text
}
