//! Progress as one live line on standard error, drawn only on a terminal.

#[cfg(test)]
mod tests;

use tenet_engine::{Sink, Update};

use crate::output::Stream;

/// Erases the current terminal line and returns to its start.
const ERASE: &str = "\r\u{1b}[2K";

/// One line that each progress update replaces. When standard error is not a terminal it
/// draws nothing.
#[derive(Debug)]
pub(crate) struct LiveLine<'out> {
    is_drawn: bool,
    is_enabled: bool,
    width: usize,
    writer: &'out mut dyn Stream,
}

impl<'out> LiveLine<'out> {
    /// Erase the line, so the report starts on a clean one.
    pub(crate) fn clear(&mut self) {
        if self.is_drawn {
            drop(self.writer.write_all(ERASE.as_bytes()));
            drop(self.writer.flush());
            self.is_drawn = false;
        }
    }

    /// A line on `writer`, drawn only when `is_enabled`, at most `width` columns wide.
    pub(crate) fn new(writer: &'out mut dyn Stream, is_enabled: bool, width: usize) -> Self {
        Self {
            is_drawn: false,
            is_enabled,
            width,
            writer,
        }
    }
}

impl LiveLine<'_> {
    /// Show `line` in place of the line drawn before.
    pub(crate) fn show(&mut self, line: &str) {
        if !self.is_enabled {
            return;
        }

        let text: String = strip_escapes(line)
            .chars()
            .filter(|character| !is_hidden(*character))
            .take(self.width.saturating_sub(1))
            .collect();
        // A failed progress write loses one update, and the report is still written.
        drop(write!(self.writer, "{ERASE}{text}"));
        drop(self.writer.flush());
        self.is_drawn = true;
    }
}

impl Sink for LiveLine<'_> {
    fn update(&mut self, update: Update) {
        match update {
            Update::Cost(_) => {},
            Update::Progress(progress) => {
                let line = match &progress.contract {
                    Some(contract) => format!("{contract}  {}", progress.text),
                    None => progress.text,
                };
                self.show(&line);
            },
        }
    }
}

/// `text` without its terminal escape sequences: CSI (`ESC [` up to a final byte), OSC (`ESC ]`
/// up to BEL or `ESC \\`) and two-character escapes.
fn strip_escapes(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut characters = text.chars();

    while let Some(character) = characters.next() {
        if character != '\u{1b}' {
            kept.push(character);
            continue;
        }

        match characters.next() {
            Some('[') => {
                let _final: Option<char> = characters
                    .by_ref()
                    .find(|code| ('\u{40}'..='\u{7e}').contains(code));
            },
            Some(']') => {
                let mut previous = ' ';
                let _end: Option<char> = characters.by_ref().find(|code| {
                    let end = *code == '\u{7}' || (previous == '\u{1b}' && *code == '\\');
                    previous = *code;
                    end
                });
            },
            Some(_) | None => {},
        }
    }

    kept
}

/// A control character or a bidirectional control, which progress text never prints.
const fn is_hidden(character: char) -> bool {
    character.is_control()
        || matches!(
            character,
            '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'
        )
}
