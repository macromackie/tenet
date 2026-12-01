use core::iter::repeat_n;

use tenet_contracts::{Kind, PieceKind};

use super::{
    Draw,
    paint::Tone,
    words::{count, fill_to_width, format_percent},
};
use crate::{Piece, Report, clean::clean_line};

/// The factor that doubles a count, so that halving it again rounds to the nearest cell.
const TWICE: usize = 2;

/// The cells of a bar.
const BAR_CELLS: usize = 10;

/// The first line of the map: the project, its contracts, the catch rate and the script share.
/// A number not known yet is left out.
pub(crate) fn draw_header(draw: &Draw<'_>, report: &Report) -> String {
    let summary = &report.summary;
    let name = draw
        .paint
        .mark(Tone::Bold, &clean_line(&report.project.name));
    let contracts = report.project.contracts;

    if contracts == 0 {
        return format!("{name}   no contracts yet");
    }

    let mut parts = vec![name, count(contracts, "contract", "contracts")];

    if let Some(rate) = summary.catch_rate {
        parts.push(format!("catches {} of planted bugs", format_percent(rate)));
    }

    if let Some(share) = summary.script_share {
        parts.push(format!("{} settled by script", format_percent(share)));
    }

    parts.join("   ")
}

/// One row per piece: its path, kind, a bar of the share of its clauses that hold, and what
/// needs attention.
pub(crate) fn draw_rows(draw: &Draw<'_>, pieces: &[Piece]) -> Vec<String> {
    let paths: Vec<String> = pieces.iter().map(|piece| clean_line(&piece.path)).collect();
    let path_width = paths
        .iter()
        .map(|path| path.chars().count())
        .max()
        .unwrap_or_default();
    let kind_width = pieces
        .iter()
        .map(|piece| describe_piece_kind(piece.kind).len())
        .max()
        .unwrap_or_default();
    pieces
        .iter()
        .zip(&paths)
        .map(|(piece, path)| {
            let (status, tone) = describe_status(piece);
            let kind = fill_to_width(describe_piece_kind(piece.kind), kind_width);
            let line = format!(
                "  {}   {kind}   {}   {}",
                fill_to_width(path, path_width),
                draw_bar(draw, piece),
                draw.paint.mark(tone, &status)
            );
            line.trim_end().to_owned()
        })
        .collect()
}

/// For each piece with a proposed split, the reason and the parts.
pub(crate) fn draw_splits(draw: &Draw<'_>, pieces: &[Piece]) -> Vec<Vec<String>> {
    pieces
        .iter()
        .filter(|piece| !piece.split.is_empty())
        .map(|piece| {
            let title = draw.paint.mark(Tone::Unverified, "split proposed");
            let mut lines = vec![format!(
                "{title}  {}",
                draw.paint.mark(Tone::Bold, &clean_line(&piece.path))
            )];

            if let Some(reason) = piece
                .reason
                .as_deref()
                .map(clean_line)
                .filter(|text| !text.is_empty())
            {
                lines.push(format!("  {reason}"));
            }

            let paths: Vec<String> = piece
                .split
                .iter()
                .map(|part| clean_line(&part.path))
                .collect();
            let width = paths
                .iter()
                .map(|path| path.chars().count())
                .max()
                .unwrap_or_default();

            for (part, path) in piece.split.iter().zip(&paths) {
                lines.push(format!(
                    "    {}   {}",
                    fill_to_width(path, width),
                    describe_kind(part.kind)
                ));
            }

            lines
        })
        .collect()
}

/// The kind of a contract in plain words.
pub(crate) const fn describe_kind(kind: Kind) -> &'static str {
    match kind {
        Kind::Boundary => "boundary",
        Kind::Function => "function",
        Kind::Machine => "machine",
        Kind::Package => "package",
    }
}

fn draw_bar(draw: &Draw<'_>, piece: &Piece) -> String {
    if piece.kind == PieceKind::Exempt {
        return fill_to_width("", BAR_CELLS);
    }

    let full = count_filled_cells(piece);
    let paint = draw.paint;
    let held: String = repeat_n(paint.draw_full_cell(), full).collect();
    let open: String = repeat_n(paint.draw_empty_cell(), BAR_CELLS.saturating_sub(full)).collect();
    format!(
        "{}{}",
        paint.mark(Tone::Holds, &held),
        paint.mark(Tone::Dim, &open)
    )
}

/// The cells of a bar that hold, rounded, so that a bar is full only when every clause holds and
/// empty only when none does.
fn count_filled_cells(piece: &Piece) -> usize {
    let total = piece
        .holds
        .saturating_add(piece.violated)
        .saturating_add(piece.unverified);
    let twice = total.saturating_mul(TWICE);
    let rounded = piece
        .holds
        .saturating_mul(BAR_CELLS)
        .saturating_mul(TWICE)
        .saturating_add(total)
        .checked_div(twice)
        .unwrap_or_default();

    if piece.holds == 0 {
        0
    } else if piece.holds < total {
        rounded.clamp(1, BAR_CELLS.saturating_sub(1))
    } else {
        BAR_CELLS
    }
}

const fn describe_piece_kind(kind: PieceKind) -> &'static str {
    match kind {
        PieceKind::Boundary => "boundary",
        PieceKind::Exempt => "exempt",
        PieceKind::Function => "function",
        PieceKind::Machine => "machine",
        PieceKind::Mixed => "mixed",
        PieceKind::Package => "package",
    }
}

/// What a row says after its bar: the count violated, a proposed split, the count unverified,
/// or that all hold.
fn describe_status(piece: &Piece) -> (String, Tone) {
    if piece.kind == PieceKind::Exempt {
        let reason = piece.reason.as_deref().map(clean_line).unwrap_or_default();

        return (reason, Tone::Dim);
    }

    if piece.violated > 0 {
        return (format!("{} violated", piece.violated), Tone::Violated);
    }

    if !piece.split.is_empty() {
        return ("split proposed".to_owned(), Tone::Unverified);
    }

    if piece.unverified > 0 {
        return (format!("{} unverified", piece.unverified), Tone::Unverified);
    }

    if piece.holds > 0 {
        return ("all hold".to_owned(), Tone::Holds);
    }

    ("no clauses yet".to_owned(), Tone::Dim)
}
