//! The program's only handles to standard output, standard error and the terminal.
//!
//! Standard output carries only the report. Progress, prompts and Tenet's own failures go to
//! standard error.

use core::fmt;
use std::io::{self, IsTerminal as _, Write};

use console::Term;

/// The character a terminal sends for Ctrl-C when it reads keys one at a time.
pub(crate) const INTERRUPT_KEY: char = '\u{3}';

/// The keys a person presses, one at a time. `None` means the input ended.
pub(crate) trait Keys: fmt::Debug {
    /// The next key.
    fn read_key(&mut self) -> io::Result<Option<char>>;
}

/// A stream a run writes to, which tells what it is when debugged.
pub(crate) trait Stream: Write + fmt::Debug + Send {}

impl<Writer: Write + fmt::Debug + Send> Stream for Writer {}

/// The terminal width when standard output is not a terminal.
const DEFAULT_WIDTH: usize = 80;

/// Which standard streams are terminals, and how wide standard output is.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) struct Terminals {
    pub is_stderr_terminal: bool,
    pub is_stdin_terminal: bool,
    pub is_stdout_terminal: bool,
    pub width: usize,
}

/// The keys a person presses at a prompt, read from the terminal one at a time.
#[derive(Debug)]
pub(crate) struct TerminalKeys {
    term: Term,
}

impl Keys for TerminalKeys {
    fn read_key(&mut self) -> io::Result<Option<char>> {
        match self.term.read_char() {
            Ok(key) => Ok(Some(key)),
            Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => Ok(None),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => Ok(Some(INTERRUPT_KEY)),
            Err(error) => Err(error),
        }
    }
}

/// The keys a person presses, read from the terminal.
pub(crate) fn open_keys() -> TerminalKeys {
    TerminalKeys {
        term: Term::stderr(),
    }
}

/// Standard error, which carries progress, prompts and Tenet's own failures.
#[expect(
    clippy::disallowed_methods,
    reason = "This module holds the program's only handle to standard error."
)]
pub(crate) fn open_stderr() -> io::Stderr {
    io::stderr()
}

/// Standard output, which carries only the report.
#[expect(
    clippy::disallowed_methods,
    reason = "This module holds the program's only handle to standard output."
)]
pub(crate) fn open_stdout() -> io::Stdout {
    io::stdout()
}

/// Which streams are terminals now.
pub(crate) fn read_terminals() -> Terminals {
    let stdout = open_stdout().is_terminal();
    let width = Term::stdout()
        .size_checked()
        .map_or(DEFAULT_WIDTH, |(_, columns)| usize::from(columns));
    Terminals {
        is_stderr_terminal: open_stderr().is_terminal(),
        is_stdin_terminal: io::stdin().is_terminal(),
        is_stdout_terminal: stdout,
        width: if stdout { width } else { DEFAULT_WIDTH },
    }
}

/// Print `text` on standard error and nothing else. A panic uses it, so it ignores a failed
/// write: there is nowhere left to report one.
pub(crate) fn write_error(text: &str) {
    drop(open_stderr().write_all(text.as_bytes()));
}

/// Print `text` on standard output and nothing else, ignoring a failed write: after a panic
/// there is nowhere left to report one.
pub(crate) fn write_report(text: &str) {
    drop(open_stdout().write_all(text.as_bytes()));
}
