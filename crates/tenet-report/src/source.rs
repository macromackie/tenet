use alloc::collections::BTreeMap;

/// Reads one line of a project file for a snippet.
///
/// The renderer reads no file itself: the caller
/// that already holds the source answers here. `path` is relative to the project root and `line`
/// is 1-based. `None` means the line cannot be read, and the finding is printed without a snippet.
pub trait SourceLines {
    /// The text of `line` in `path`, without its line break.
    fn read_line(&self, path: &str, line: usize) -> Option<String>;
}

/// A source that holds no file, for a report with nothing to draw.
#[derive(Clone, Copy, Debug, Default)]
pub struct NoSources;

impl SourceLines for NoSources {
    #[inline]
    fn read_line(&self, _path: &str, _line: usize) -> Option<String> {
        None
    }
}

/// Whole file texts by path.
impl SourceLines for BTreeMap<String, String> {
    #[inline]
    fn read_line(&self, path: &str, line: usize) -> Option<String> {
        let index = line.checked_sub(1)?;
        self.get(path)?.lines().nth(index).map(str::to_owned)
    }
}
