use core::iter::repeat_n;

use tenet_contracts::Finding;

use super::{
    Draw,
    paint::{Paint, Tone},
    words::fill_to_width,
};
use crate::{
    DocumentProblem,
    clean::{clean_line, clean_source},
};

/// The columns between a line number and the frame.
const GUTTER_PADDING_COLUMNS: usize = 2;

/// The most lines a span shows before it leaves out its middle.
const MAX_SPAN_LINES: usize = 4;
/// The lines shown at each end of a span whose middle is left out.
const END_LINES: usize = 2;

/// A located span to draw. Lines and columns are 1-based, and `end_column` is the column just
/// past the span.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Span<'text> {
    column: Option<usize>,
    end_column: Option<usize>,
    end_line: Option<usize>,
    label: Option<&'text str>,
    line: usize,
    path: &'text str,
}

/// One source line of a span, cleaned, with its display columns.
#[derive(Debug)]
struct Shown {
    columns: Vec<usize>,
    number: usize,
    text: String,
}

impl<'text> Span<'text> {
    fn find_last_line(&self) -> usize {
        self.end_line
            .filter(|end| *end >= self.line)
            .unwrap_or(self.line)
    }

    /// The display columns a line of the span underlines, as a start and an end.
    fn find_underline(&self, shown: &Shown) -> (usize, usize) {
        let width = shown.text.chars().count();
        let indent = width.saturating_sub(shown.text.trim_start().chars().count());
        let at = |column: usize| {
            let index = column.saturating_sub(1);
            shown
                .columns
                .get(index)
                .or_else(|| shown.columns.last())
                .copied()
                .unwrap_or(width)
        };
        let start = match self.column {
            Some(column) if shown.number == self.line => at(column).min(width),
            Some(_) | None => indent,
        };
        let end = match self.end_column {
            Some(column) if shown.number == self.find_last_line() => at(column).min(width),
            Some(_) | None => width,
        };
        (start, end.max(start.saturating_add(1)))
    }

    /// The span of a finding, marked with its label.
    pub(crate) fn from_finding(finding: &'text Finding) -> Self {
        Self {
            column: finding.column,
            end_column: finding.end_column,
            end_line: finding.end_line,
            label: Some(&finding.label),
            line: finding.line,
            path: &finding.path,
        }
    }

    /// The span of a located document problem.
    pub(crate) fn from_problem(problem: &'text DocumentProblem) -> Self {
        Self {
            column: problem.column,
            end_column: None,
            end_line: None,
            label: problem.label.as_deref(),
            line: problem.line,
            path: &problem.path,
        }
    }

    /// `path:line:column`, or `path:line` without a column.
    pub(crate) fn render_location(&self) -> String {
        let path = clean_line(self.path);

        match self.column {
            Some(column) => format!("{path}:{}:{column}", self.line),
            None => format!("{path}:{}", self.line),
        }
    }
}

/// The snippet of a span: the frame, the offending lines with their numbers, and the underline
/// with its label. `None` when a line cannot be read.
pub(crate) fn draw_span(draw: &Draw<'_>, span: &Span<'_>, tone: Tone) -> Option<Vec<String>> {
    let shown = read_lines(draw, span)?;
    let digits = shown
        .iter()
        .map(|line| line.number.to_string().len())
        .max()
        .unwrap_or(1);
    let margin = fill_to_width("", digits.saturating_add(GUTTER_PADDING_COLUMNS));
    let paint = draw.paint;
    let side = paint.mark(Tone::Gutter, paint.draw_frame_side());
    let top = paint.mark(Tone::Gutter, paint.draw_frame_top());
    let mut lines = vec![format!(
        "{margin}{top}{}{}",
        span.render_location(),
        paint.mark(Tone::Gutter, "]")
    )];
    let mut previous: Option<usize> = None;

    for line in &shown {
        if previous.is_some_and(|number| number.saturating_add(1) < line.number) {
            lines.push(format!(
                "{margin}{}",
                paint.mark(Tone::Gutter, paint.draw_frame_skip())
            ));
        }

        previous = Some(line.number);
        let number = paint.mark(Tone::Gutter, &format!("{:>digits$}", line.number));
        let code = if line.text.is_empty() {
            String::new()
        } else {
            format!(" {}", line.text)
        };
        lines.push(format!(" {number} {side}{code}"));

        if !line.text.trim().is_empty() {
            let last = line.number == span.find_last_line();
            lines.push(render_underline_row(paint, span, line, last, tone, &margin));
        }
    }

    lines.push(format!(
        "{margin}{}",
        paint.mark(Tone::Gutter, paint.draw_frame_bottom())
    ));
    Some(lines)
}

fn read_lines(draw: &Draw<'_>, span: &Span<'_>) -> Option<Vec<Shown>> {
    let last = span.find_last_line();
    let count = last.saturating_sub(span.line).saturating_add(1);
    let numbers: Vec<usize> = if count > MAX_SPAN_LINES {
        let head = span.line..span.line.saturating_add(END_LINES);
        let tail = last.saturating_sub(END_LINES).saturating_add(1)..=last;
        head.chain(tail).collect()
    } else {
        (span.line..=last).collect()
    };
    numbers
        .into_iter()
        .map(|number| {
            let raw = draw.sources.read_line(span.path, number)?;
            let (text, columns) = clean_source(&raw);
            Some(Shown {
                columns,
                number,
                text,
            })
        })
        .collect()
}

fn render_underline_row(
    paint: Paint,
    span: &Span<'_>,
    shown: &Shown,
    is_last: bool,
    tone: Tone,
    margin: &str,
) -> String {
    let (start, end) = span.find_underline(shown);
    let marks: String = repeat_n(paint.draw_underline(), end.saturating_sub(start)).collect();
    let label = span
        .label
        .filter(|_| is_last)
        .map(clean_line)
        .filter(|text| !text.is_empty())
        .map(|text| format!("  {text}"))
        .unwrap_or_default();
    let side = paint.mark(Tone::Gutter, paint.draw_frame_side());
    format!(
        "{margin}{side} {}{}",
        fill_to_width("", start),
        paint.mark(tone, &format!("{marks}{label}"))
    )
}
