use std::io;

use serde::Serialize;

/// One located problem with a file Tenet reads or writes. `path` is relative to the project root
/// when the file is inside it. `line` and `column` are 1-based.
///
/// It reads as its quoted location and its message, such as `"CONTRACT.md:3:1": the clause has no
/// sentence`.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, thiserror::Error)]
#[error("{:?}: {message:#}", self.render_location())]
pub struct Problem {
    pub column: Option<usize>,
    pub help: Option<String>,
    pub line: Option<usize>,
    pub message: String,
    pub path: String,
}

impl Problem {
    /// A problem reading or writing `path`.
    #[inline]
    #[must_use]
    pub fn from_io(path: &str, error: &io::Error) -> Self {
        Self::new(path, format!("cannot access the file: {error}"))
    }

    /// A problem with the file at `path`, with no line yet.
    #[inline]
    #[must_use]
    pub fn new(path: &str, message: String) -> Self {
        Self {
            column: None,
            help: None,
            line: None,
            message,
            path: path.to_owned(),
        }
    }

    /// The path with its line and column when known, such as `CONTRACT.md:3:1`.
    fn render_location(&self) -> String {
        let mut location = self.path.clone();

        for number in [self.line, self.column].into_iter().flatten() {
            location.push(':');
            location.push_str(&number.to_string());
        }

        location
    }

    /// The same problem, with a sentence that says what to do.
    #[inline]
    #[must_use]
    pub fn with_help(self, help: &str) -> Self {
        Self {
            help: Some(help.to_owned()),
            ..self
        }
    }

    /// The same problem, located at `line` and `column`.
    #[inline]
    #[must_use]
    pub fn with_location(self, line: usize, column: Option<usize>) -> Self {
        Self {
            column,
            line: Some(line),
            ..self
        }
    }
}
