use super::{
    Draw,
    card::render_row,
    paint::Tone,
    snippet::{Span, draw_span},
    words::{count, fill_to_width, format_cost, format_duration},
};
use crate::{Action, Failure, Report, clean::clean_line};

/// Twice one hundred percent, so that adding `total` before halving rounds to the nearest
/// percent.
const TWICE_HUNDRED_PERCENT: usize = 200;

/// The factor that undoes doubling.
const TWICE: usize = 2;

/// The lines of the files Tenet wrote: what it did, the path, and why.
pub(crate) fn draw_changes(draw: &Draw<'_>, report: &Report) -> Vec<String> {
    let paths: Vec<String> = report
        .changes
        .iter()
        .map(|change| clean_line(&change.path))
        .collect();
    let width = paths
        .iter()
        .map(|path| path.chars().count())
        .max()
        .unwrap_or_default();
    report
        .changes
        .iter()
        .zip(&paths)
        .map(|(change, path)| {
            let (word, tone) = match change.action {
                Action::Created => ("created", Tone::Holds),
                Action::Removed => ("removed", Tone::Violated),
                Action::Updated => ("updated", Tone::Bold),
            };
            let what = clean_line(&change.what);
            let line = format!(
                "  {}  {}   {what}",
                draw.paint.mark(tone, word),
                fill_to_width(path, width)
            );
            line.trim_end().to_owned()
        })
        .collect()
}

/// The card of Tenet's own failure: what failed, the offending line of a malformed file, and
/// what to do.
pub(crate) fn draw_failure(draw: &Draw<'_>, failure: &Failure) -> Vec<String> {
    let message = clean_line(&failure.message);
    let paint = draw.paint;
    let mut lines = vec![format!(
        "{}  {message}",
        paint.mark(Tone::Violated, "error")
    )];

    if let Some(problem) = &failure.document {
        let span = Span::from_problem(problem);
        let drawn = draw_span(draw, &span, Tone::Violated);
        lines
            .extend(drawn.unwrap_or_else(|| vec![render_row(draw, "at", &span.render_location())]));
    }

    lines.push(render_row(draw, "code", &clean_line(&failure.code)));

    if let Some(help) = failure
        .help
        .as_deref()
        .map(clean_line)
        .filter(|text| !text.is_empty())
    {
        lines.push(render_row(draw, "help", &help));
    }

    lines
}

/// The commands to run next, one per line, each after why.
pub(crate) fn draw_next(draw: &Draw<'_>, report: &Report) -> Vec<String> {
    report
        .next
        .iter()
        .map(|next| {
            let command = draw.paint.mark(Tone::Bold, &clean_line(&next.command));
            let why = clean_line(&next.why);

            if why.is_empty() {
                format!("  Next: {command}")
            } else {
                format!("  {why}   Next: {command}")
            }
        })
        .collect()
}

/// Things the reader should know that are not about a clause.
pub(crate) fn draw_notices(draw: &Draw<'_>, report: &Report) -> Vec<String> {
    report
        .notices
        .iter()
        .map(|notice| clean_line(notice))
        .filter(|notice| !notice.is_empty())
        .map(|notice| format!("  {}  {notice}", draw.paint.mark(Tone::Unverified, "note")))
        .collect()
}

/// One line with the clause counts, the share settled by script, the cost and the time.
pub(crate) fn draw_summary(draw: &Draw<'_>, report: &Report) -> String {
    let summary = &report.summary;
    let total = summary
        .holds
        .saturating_add(summary.violated)
        .saturating_add(summary.unverified);
    let paint = draw.paint;
    let mut parts = Vec::new();

    if total == 0 {
        parts.push("no clauses considered".to_owned());
    } else {
        let mut counts = vec![paint.mark(Tone::Holds, &count(summary.holds, "holds", "hold"))];

        if summary.violated > 0 {
            counts.push(paint.mark(Tone::Violated, &format!("{} violated", summary.violated)));
        }

        if summary.unverified > 0 {
            counts.push(paint.mark(
                Tone::Unverified,
                &format!("{} unverified", summary.unverified),
            ));
        }

        parts.push(format!(
            "{}: {}",
            count(total, "clause", "clauses"),
            counts.join(", ")
        ));

        if let Some(share) = compute_whole_percent(summary.by_script, total) {
            parts.push(format!("{share}% by script"));
        }
    }

    if summary.cached > 0 {
        parts.push(format!("{} cached", summary.cached));
    }

    parts.push(format_cost(summary.cost_usd));
    parts.push(format_duration(summary.duration_ms));
    parts.join("   ")
}

/// `part` of `total` as a whole percent, rounded.
fn compute_whole_percent(part: usize, total: usize) -> Option<usize> {
    let scaled = part
        .checked_mul(TWICE_HUNDRED_PERCENT)?
        .checked_add(total)?;
    scaled.checked_div(total.checked_mul(TWICE)?)
}
