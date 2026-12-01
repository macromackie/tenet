/// One line of a text. `start` is the byte offset where it starts. `text`
/// has no line break and no carriage return. `number` is 1-based.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Line<'text> {
    pub number: usize,
    pub start: usize,
    pub text: &'text str,
}

/// Split a text into its lines, keeping their byte offsets.
pub(crate) fn split_lines(text: &str) -> Vec<Line<'_>> {
    let mut lines = Vec::new();
    let mut start = 0_usize;

    for (number, raw) in (1_usize..).zip(text.split_inclusive('\n')) {
        let end = start.saturating_add(raw.len());
        let bare = raw.strip_suffix('\n').unwrap_or(raw);
        lines.push(Line {
            number,
            start,
            text: bare.strip_suffix('\r').unwrap_or(bare),
        });
        start = end;
    }

    lines
}

/// The text from the start of line `from` to the start of line `to`, or to the end of the text
/// when `to` is past the last line.
pub(crate) fn slice_lines<'text>(
    text: &'text str,
    lines: &[Line<'_>],
    from: usize,
    to: usize,
) -> &'text str {
    let start = lines.get(from).map_or(text.len(), |line| line.start);
    let end = lines.get(to).map_or(text.len(), |line| line.start);
    text.get(start..end).unwrap_or_default()
}

/// The 1-based line and column of a byte offset in a text.
pub(crate) fn find_line_column(text: &str, offset: usize) -> (usize, usize) {
    let before = text.get(..offset).unwrap_or(text);
    let line = before
        .bytes()
        .filter(|byte| *byte == b'\n')
        .count()
        .saturating_add(1);
    let line_start = before.rfind('\n').map_or(0, |at| at.saturating_add(1));
    let column = before
        .get(line_start..)
        .unwrap_or_default()
        .chars()
        .count()
        .saturating_add(1);
    (line, column)
}
