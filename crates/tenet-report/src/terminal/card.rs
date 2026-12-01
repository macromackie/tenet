use tenet_contracts::{Finding, State};

use super::{
    Draw,
    paint::Tone,
    snippet::{Span, draw_span},
    words::{
        describe_decided_by,
        describe_reason,
        describe_source,
        describe_state,
        fill_to_width,
        pick_state_tone,
        quote_argument,
    },
};
use crate::{
    ClauseReport,
    ContractReport,
    FindingReport,
    clean::{clean_line, clean_source},
};

/// The width of a row name, such as `observed` or `found by`.
const ROW_NAME: usize = 8;
/// The width a fix summary is padded to before its command.
const FIX_SUMMARY: usize = 30;
/// The most lines of a check's output a finding shows.
const OUTPUT_LINES: usize = 20;

/// One row of a card: an indented, dimmed name and its value.
pub(crate) fn render_row(draw: &Draw<'_>, name: &str, value: &str) -> String {
    format!(
        "  {}  {value}",
        draw.paint.mark(Tone::Dim, &fill_to_width(name, ROW_NAME))
    )
}

/// Rows for several lines under one name, with the name on the first only.
pub(crate) fn render_rows(draw: &Draw<'_>, name: &str, values: &[String]) -> Vec<String> {
    values
        .iter()
        .enumerate()
        .map(|(index, value)| render_row(draw, if index == 0 { name } else { "" }, value))
        .collect()
}

/// The header of a card: a word in a tone, a name and a sentence.
pub(crate) fn render_header(
    draw: &Draw<'_>,
    word: &str,
    tone: Tone,
    name: &str,
    text: &str,
) -> String {
    let paint = draw.paint;
    let name_part = paint.mark(Tone::Bold, &format!("{}:", clean_line(name)));
    format!(
        "{}  {name_part} {}",
        paint.mark(tone, word),
        clean_line(text)
    )
}

/// The card of one clause. A violated clause shows each finding with its span and rows, an
/// unverified one its reason and where each finding is, and one that holds what decided it.
pub(crate) fn draw_clause(
    draw: &Draw<'_>,
    contract: &ContractReport,
    clause: &ClauseReport,
) -> Vec<String> {
    let state = clause.state;
    let mut lines = vec![render_header(
        draw,
        describe_state(state),
        pick_state_tone(state),
        &contract.name,
        &clause.sentence,
    )];

    match state {
        State::Violated if !clause.findings.is_empty() => {
            for (index, finding) in clause.findings.iter().enumerate() {
                lines.extend(draw_finding(draw, contract, clause, finding, index == 0));
            }
        },
        State::Violated => {
            lines.push(render_row(draw, "source", &describe_source(&clause.source)));
            lines.push(render_row(
                draw,
                "found by",
                &describe_found_by(clause, describe_decided_by(clause.by)),
            ));
        },
        State::Unverified => {
            let why = clause
                .reason
                .map_or("the clause could not be decided", describe_reason);
            lines.push(render_row(draw, "why", why));
            lines.extend(
                clause
                    .findings
                    .iter()
                    .map(|report| render_at_row(draw, &report.finding)),
            );
        },
        State::Holds => {
            lines.push(render_row(draw, "source", &describe_source(&clause.source)));
            lines.push(render_row(
                draw,
                "checked",
                &describe_found_by(clause, &format!("by {}", describe_decided_by(clause.by))),
            ));
        },
    }

    lines
}

fn draw_finding(
    draw: &Draw<'_>,
    contract: &ContractReport,
    clause: &ClauseReport,
    report: &FindingReport,
    is_first: bool,
) -> Vec<String> {
    let finding = &report.finding;
    let span = Span::from_finding(finding);
    let mut lines = draw_span(draw, &span, Tone::Violated)
        .unwrap_or_else(|| vec![render_at_row(draw, finding)]);
    lines.extend(render_evidence_rows(draw, report));

    if is_first {
        lines.push(render_row(draw, "source", &describe_source(&clause.source)));
    }

    lines.push(render_row(
        draw,
        "found by",
        &describe_found_by(clause, &clean_line(&report.found_by)),
    ));

    if let Some(fix) = &finding.fix {
        let command = format!("tenet fix {}", quote_argument(&contract.name));
        let summary = fill_to_width(&clean_line(&fix.summary), FIX_SUMMARY);
        lines.push(render_row(
            draw,
            "fix",
            &format!("{summary}   {}", draw.paint.mark(Tone::Bold, &command)),
        ));
    }

    lines
}

/// A finding's location and its label on one row, for a span with no source line to draw.
fn render_at_row(draw: &Draw<'_>, finding: &Finding) -> String {
    let span = Span::from_finding(finding);
    let label = clean_line(&finding.label);
    let at = if label.is_empty() {
        span.render_location()
    } else {
        format!("{}   {label}", span.render_location())
    };
    render_row(draw, "at", &at)
}

/// What was observed against what was expected, or the tail of the check's output when no
/// keeper explained the failure.
fn render_evidence_rows(draw: &Draw<'_>, report: &FindingReport) -> Vec<String> {
    let finding = &report.finding;
    let observed = finding
        .observed
        .as_deref()
        .map(clean_line)
        .filter(|text| !text.is_empty());
    let expected = finding
        .expected
        .as_deref()
        .map(clean_line)
        .filter(|text| !text.is_empty());

    match (observed, expected) {
        (Some(seen), Some(wanted)) => {
            vec![render_row(
                draw,
                "observed",
                &format!("{seen}, expected {wanted}"),
            )]
        },
        (Some(seen), None) => vec![render_row(draw, "observed", &seen)],
        (None, Some(wanted)) => vec![render_row(draw, "expected", &wanted)],
        (None, None) => {
            let output = report.output.as_deref().unwrap_or_default();
            let kept: Vec<String> = output
                .lines()
                .map(|line| clean_source(line).0)
                .filter(|line| !line.is_empty())
                .collect();
            let tail = kept
                .get(kept.len().saturating_sub(OUTPUT_LINES)..)
                .unwrap_or_default();
            render_rows(draw, "output", tail)
        },
    }
}

fn describe_found_by(clause: &ClauseReport, how: &str) -> String {
    if clause.did_hit_cache {
        format!("{how}, reused from the verdict cache")
    } else {
        how.to_owned()
    }
}
