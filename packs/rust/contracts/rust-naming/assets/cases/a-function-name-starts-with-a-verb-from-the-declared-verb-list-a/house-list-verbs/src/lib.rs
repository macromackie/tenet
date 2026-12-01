//! Lines of a report.

/// One line of a report.
pub struct Line {
    text: String,
}

impl Line {
    /// The line as a reader sees it.
    #[must_use]
    pub fn describe(&self) -> String {
        format!("line: {}", self.text)
    }

    /// The line with a reply appended.
    #[must_use]
    pub fn answer_with(&self, reply: &str) -> String {
        format!("{} {reply}", self.text)
    }
}
