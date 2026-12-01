use tenet_contracts::{DecidedBy, QuestionKind, Reason, State};

use crate::{
    Action,
    ClauseReport,
    ContractReport,
    Report,
    SourceLines,
    Terminal,
    clean::clean_line,
    terminal::{Draw, draw_cards},
};

/// The fewest backticks that open a Markdown code fence.
const FENCE_MIN_MARKS: usize = 3;

/// Code fences in a comment are drawn for a wide view with UTF-8 and no color.
const FENCED: Terminal = Terminal {
    is_color_allowed: false,
    is_terminal: false,
    is_utf8: true,
    width: 100,
};
/// The spaces between a summary row's label and its value.
const GAP: usize = 3;

/// The pull request rendering, in Markdown: the summary block, then each violation in a code
/// fence, then the open questions as a list. The result ends with a newline.
#[inline]
#[must_use]
pub fn render_pull_request(report: &Report, sources: &dyn SourceLines) -> String {
    let draw = Draw::new(&FENCED, sources);
    let mut parts = vec![render_fence(&render_summary_block(report))];
    let cards = draw_cards(&draw, report, &[State::Violated]);

    if !cards.is_empty() {
        parts.push("### Violations".to_owned());
        parts.extend(cards.iter().map(|card| render_fence(&card.join("\n"))));
    }

    if !report.questions.is_empty() {
        parts.push("### Questions".to_owned());
        parts.push(render_question_list(report));
    }

    let mut text = parts.join("\n\n");
    text.push('\n');
    text
}

/// Markdown text with each character that could format, link or mention escaped.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());

    for character in clean_line(text).chars() {
        if "\\`*_[]<>|#@!~".contains(character) {
            out.push('\\');
        }

        out.push(character);
    }

    out
}

/// `text` in a code fence longer than any run of backticks inside it.
fn render_fence(text: &str) -> String {
    let longest = text
        .split(|character| character != '`')
        .map(str::len)
        .max()
        .unwrap_or_default();
    let marks = "`".repeat(longest.saturating_add(1).max(FENCE_MIN_MARKS));
    format!("{marks}text\n{text}\n{marks}")
}

const fn describe_question_kind(kind: QuestionKind) -> &'static str {
    match kind {
        QuestionKind::BehaviorChange => "behavior change",
        QuestionKind::Disagreement => "disagreement",
        QuestionKind::FailingDerived => "failing derived clause",
        QuestionKind::NewClause => "new clause",
        QuestionKind::PackUpdate => "pack update",
        QuestionKind::Split => "split",
        QuestionKind::UnclearBug => "unclear bug",
    }
}

fn render_question_list(report: &Report) -> String {
    let mut lines = Vec::new();

    for item in &report.questions {
        let question = &item.question;
        let detail = question
            .detail
            .as_deref()
            .map(|text| format!(" {}", escape(text)))
            .unwrap_or_default();
        lines.push(format!(
            "- **{}**: {}{detail}",
            escape(&item.contract),
            escape(&question.text)
        ));

        for option in &question.options {
            let command = format!(
                "tenet review {} {}",
                clean_line(&question.id),
                clean_line(&option.key)
            );
            lines.push(format!("  - `{command}`: {}", escape(&option.label)));
        }
    }

    lines.join("\n")
}

/// `contract: "sentence"`, without the sentence's final period.
fn quote_clause(contract: &ContractReport, clause: &ClauseReport) -> String {
    let sentence = clean_line(&clause.sentence);
    format!(
        "{}: \"{}\"",
        clean_line(&contract.name),
        sentence.strip_suffix('.').unwrap_or(&sentence)
    )
}

/// Every clause of the report with its contract.
fn list_clauses(report: &Report) -> Vec<(&ContractReport, &ClauseReport)> {
    report
        .contracts
        .iter()
        .flat_map(|contract| {
            contract
                .clauses
                .iter()
                .map(move |clause| (contract, clause))
        })
        .collect()
}

/// The lines about changed clauses and newly drafted contracts.
fn change_lines(report: &Report) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let edits: Vec<String> = report
        .changes
        .iter()
        .filter_map(|change| change.clause.as_ref())
        .map(|edit| {
            format!(
                "    \"{}\"  became  \"{}\"",
                clean_line(&edit.before),
                clean_line(&edit.after)
            )
        })
        .collect();

    if !edits.is_empty() {
        lines.push("  Changed clause, needs your approval:".to_owned());
        lines.extend(edits);
    }

    let drafted: Vec<String> = report
        .changes
        .iter()
        .filter(|change| change.action == Action::Created && change.path.ends_with("CONTRACT.md"))
        .map(|change| clean_line(&change.what))
        .collect();

    if let [only] = drafted.as_slice() {
        lines.push(format!("  New code: 1 contract {only}"));
    } else if !drafted.is_empty() {
        lines.push(format!("  New code: {} contracts", drafted.len()));
        lines.extend(drafted.iter().map(|what| format!("    {what}")));
    } else {
        // Nothing new was drafted.
    }

    lines
}

/// One row per kind of open question.
fn build_question_rows(report: &Report) -> Vec<(String, Vec<String>)> {
    let mut kinds: Vec<QuestionKind> = report
        .questions
        .iter()
        .map(|item| item.question.kind)
        .collect();
    kinds.sort_unstable();
    kinds.dedup();
    kinds
        .into_iter()
        .map(|kind| {
            let texts: Vec<String> = report
                .questions
                .iter()
                .filter(|item| item.question.kind == kind)
                .map(|item| clean_line(&item.question.text))
                .collect();
            (
                format!("? {} {}", texts.len(), describe_question_kind(kind)),
                texts,
            )
        })
        .collect()
}

/// The rows of the summary block, as a label and its values.
fn build_summary_rows(report: &Report) -> Vec<(String, Vec<String>)> {
    let clauses = list_clauses(report);
    let holding: Vec<&ClauseReport> = clauses
        .iter()
        .map(|(_, clause)| *clause)
        .filter(|clause| clause.state == State::Holds)
        .collect();
    let by = |decided: DecidedBy| holding.iter().filter(|clause| clause.by == decided).count();
    let mut rows = Vec::new();

    if !holding.is_empty() {
        let readings = by(DecidedBy::Reading).saturating_add(by(DecidedBy::SecondReader));
        let how = format!("{} by script, {readings} by reading", by(DecidedBy::Script));
        rows.push((format!("\u{2713} {} hold", holding.len()), vec![how]));
    }

    let quote_where = |keep: &dyn Fn(&ClauseReport) -> bool| -> Vec<String> {
        clauses
            .iter()
            .filter(|(_, clause)| keep(clause))
            .map(|(contract, clause)| quote_clause(contract, clause))
            .collect()
    };
    let violated = quote_where(&|clause| clause.state == State::Violated);

    if !violated.is_empty() {
        rows.push((format!("\u{d7} {} violated", violated.len()), violated));
    }

    rows.extend(build_question_rows(report));
    let asked = [Reason::BehaviorChanged, Reason::Disagreement];
    let open = quote_where(&|clause| {
        clause.state == State::Unverified
            && !clause.reason.is_some_and(|reason| asked.contains(&reason))
    });

    if !open.is_empty() {
        rows.push((format!("? {} unverified", open.len()), open));
    }

    rows
}

fn render_summary_block(report: &Report) -> String {
    let keepers = report.contracts.len();
    let noun = if keepers == 1 { "keeper" } else { "keepers" };
    let mut lines = vec![format!("{keepers} {noun} reviewed this change")];
    let rows = build_summary_rows(report);
    let width = rows
        .iter()
        .map(|(label, _)| label.chars().count())
        .max()
        .unwrap_or_default()
        .saturating_add(GAP);

    for (label, values) in &rows {
        for (index, value) in values.iter().enumerate() {
            let shown = if index == 0 { label.as_str() } else { "" };
            lines.push(format!("  {shown:<width$}{value}"));
        }
    }

    let changes = change_lines(report);

    if !changes.is_empty() {
        lines.push(String::new());
        lines.extend(changes);
    }

    lines.join("\n")
}
