//! Removes what must never reach a reader's terminal from text that came from a model, a script
//! or a file: ANSI escapes, other control characters and bidirectional overrides.

/// The spaces a tab becomes.
const TAB: &str = "    ";

/// The columns a tab takes.
const TAB_COLUMNS: usize = 4;

/// Bidirectional formatting characters, which can make text read differently than it runs.
const BIDI_CONTROLS: [char; 12] = [
    '\u{061c}', '\u{200e}', '\u{200f}', '\u{202a}', '\u{202b}', '\u{202c}', '\u{202d}', '\u{202e}',
    '\u{2066}', '\u{2067}', '\u{2068}', '\u{2069}',
];
/// The escape character that starts an ANSI sequence.
const ESCAPE: char = '\u{1b}';
/// The control characters that text keeps: tab, line feed and carriage return.
const KEPT_CONTROLS: [char; 3] = ['\t', '\n', '\r'];
/// The one-character control sequence introducer of C1.
const CSI: char = '\u{9b}';
/// The bell, which ends an operating system command.
const BELL: char = '\u{7}';

/// Where the scanner is inside an escape sequence.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Scan {
    /// After a control sequence introducer, until its final byte.
    Control,
    /// After an escape character.
    Escape,
    /// Inside text.
    Plain,
    /// Inside a string command, until a bell or a string terminator.
    String,
    /// After an escape inside a string command.
    StringEscape,
}

/// One line of text from outside, ready to print: escapes and controls removed, every run of
/// whitespace, line breaks included, made one space, and the ends trimmed.
#[must_use]
pub(crate) fn clean_line(text: &str) -> String {
    strip(text, ' ')
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// One source line, ready to draw. A tab becomes four spaces. The result holds, for each
/// character of `text`, the display column where it starts, and one more entry for the end.
#[must_use]
pub(crate) fn clean_source(text: &str) -> (String, Vec<usize>) {
    let mut out = String::new();
    let mut columns = Vec::new();
    let mut width = 0_usize;
    let mut scan = Scan::Plain;

    for character in text.chars() {
        columns.push(width);
        let (next, keep) = advance_scan(scan, character);
        scan = next;

        if !keep || is_hidden(character) {
            continue;
        }

        if character == '\t' {
            out.push_str(TAB);
            width = width.saturating_add(TAB_COLUMNS);
        } else if !character.is_control() {
            out.push(character);
            width = width.saturating_add(1);
        } else {
            // Another control character takes no column.
        }
    }

    columns.push(width);
    (out.trim_end().to_owned(), columns)
}

/// Removes escapes and hidden characters, and writes `blank` for each tab and line break.
fn strip(text: &str, blank: char) -> String {
    let mut out = String::with_capacity(text.len());
    let mut scan = Scan::Plain;

    for character in text.chars() {
        let (next, keep) = advance_scan(scan, character);
        scan = next;

        if !keep || is_hidden(character) {
            continue;
        }

        if character.is_whitespace() {
            out.push(if character.is_control() {
                blank
            } else {
                character
            });
        } else if !character.is_control() {
            out.push(character);
        } else {
            // Another control character is dropped.
        }
    }

    out
}

fn is_hidden(character: char) -> bool {
    BIDI_CONTROLS.contains(&character)
        || (character.is_control() && !KEPT_CONTROLS.contains(&character))
}

/// Advances the escape scanner by one character, and says whether that character is text.
fn advance_scan(scan: Scan, character: char) -> (Scan, bool) {
    match scan {
        Scan::Plain => advance_plain(character),
        Scan::Escape => advance_escape(character),
        Scan::Control => {
            let done = ('\u{40}'..='\u{7e}').contains(&character);
            (if done { Scan::Plain } else { Scan::Control }, false)
        },
        Scan::String => advance_string(character),
        Scan::StringEscape => {
            match character {
                '\\' => (Scan::Plain, false),
                _ => (Scan::String, false),
            }
        },
    }
}

/// Advances the scanner from plain text: an escape or a CSI starts a sequence.
const fn advance_plain(character: char) -> (Scan, bool) {
    match character {
        ESCAPE => (Scan::Escape, false),
        CSI => (Scan::Control, false),
        _ => (Scan::Plain, true),
    }
}

/// Advances the scanner from an escape: `[` opens a control sequence, and `]`, `P`, `X`, `^` or
/// `_` a string.
const fn advance_escape(character: char) -> (Scan, bool) {
    match character {
        '[' => (Scan::Control, false),
        ']' | 'P' | 'X' | '^' | '_' => (Scan::String, false),
        _ => (Scan::Plain, false),
    }
}

/// Advances the scanner inside a string, which a bell or an escape ends.
const fn advance_string(character: char) -> (Scan, bool) {
    match character {
        BELL => (Scan::Plain, false),
        ESCAPE => (Scan::StringEscape, false),
        _ => (Scan::String, false),
    }
}

#[cfg(test)]
mod tests;
