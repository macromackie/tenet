use super::{
    Draw,
    card::{render_header, render_row},
    paint::Tone,
    words::fill_to_width,
    work::find_clause,
};
use crate::{
    FileOutcome,
    Patch,
    Report,
    clean::{clean_line, clean_source},
};

/// The width of a row name, as in a clause card.
const ROW_NAME: usize = 8;

/// The patch of `tenet fix`: the clauses it repairs, each file and what happened to it, who
/// accepted it, and the diff.
pub(crate) fn draw_patch(draw: &Draw<'_>, report: &Report, patch: &Patch) -> Vec<Vec<String>> {
    let mut fixed: Vec<String> = patch
        .fixes
        .iter()
        .map(|fix| {
            let sentence =
                find_clause_sentence(report, &fix.contract, &fix.clause).unwrap_or(&fix.clause);
            render_header(draw, "fixed", Tone::Holds, &fix.contract, sentence)
        })
        .collect();

    if fixed.is_empty() {
        fixed.push("No clause needed a fix.".to_owned());
    }

    let mut files = patch_files(draw, patch);

    if !patch.accepted_by.is_empty() {
        let names: Vec<String> = patch
            .accepted_by
            .iter()
            .map(|name| clean_line(name))
            .collect();
        files.push(render_row(
            draw,
            "accepted",
            &format!("by {}", names.join(", ")),
        ));
    }

    vec![fixed, files, draw_diff(draw, &patch.diff)]
}

/// One line per file of a patch, with what happened to it.
fn patch_files(draw: &Draw<'_>, patch: &Patch) -> Vec<String> {
    let paint = draw.paint;
    let paths: Vec<String> = patch
        .files
        .iter()
        .map(|file| clean_line(&file.path))
        .collect();
    let width = paths
        .iter()
        .map(|path| path.chars().count())
        .max()
        .unwrap_or_default();
    patch
        .files
        .iter()
        .zip(&paths)
        .map(|(file, path)| {
            let (word, tone, note) = match file.outcome {
                FileOutcome::Applied => ("applied", Tone::Holds, ""),
                FileOutcome::Created => ("created", Tone::Holds, ""),
                FileOutcome::LeftAlone => {
                    (
                        "skipped",
                        Tone::Unverified,
                        "   changed since the patch was made",
                    )
                },
            };
            format!(
                "  {}  {}{note}",
                paint.mark(tone, &fill_to_width(word, ROW_NAME)),
                if note.is_empty() {
                    path.clone()
                } else {
                    fill_to_width(path, width)
                }
            )
        })
        .collect()
}

fn find_clause_sentence<'report>(
    report: &'report Report,
    contract: &str,
    id: &str,
) -> Option<&'report str> {
    find_clause(report, contract, id).map(|clause| clause.sentence.as_str())
}

fn draw_diff(draw: &Draw<'_>, diff: &str) -> Vec<String> {
    diff.lines()
        .map(|line| {
            let text = clean_source(line).0;
            let tone = if text.starts_with("+++") || text.starts_with("---") {
                Tone::Bold
            } else if text.starts_with('+') {
                Tone::Holds
            } else if text.starts_with('-') {
                Tone::Violated
            } else if text.starts_with("@@") {
                Tone::Gutter
            } else {
                Tone::Dim
            };

            if text.is_empty() {
                String::new()
            } else {
                format!("    {}", draw.paint.mark(tone, &text))
            }
        })
        .collect()
}
