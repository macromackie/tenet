/// Why a glob of `governs` or `tenet.toml` is refused.
#[derive(Debug, thiserror::Error)]
pub enum GlobError {
    /// A glob names `.` or `..` as a path segment.
    #[error("the glob {glob:?} has a `.` or `..` segment")]
    DotSegment { glob: String },
    /// A glob is empty.
    #[error("the glob {glob:?} is empty")]
    Empty { glob: String },
    /// A glob does not compile.
    #[error("the glob {pattern:?} is not valid: {kind:#}")]
    Invalid {
        kind: globset::ErrorKind,
        pattern: String,
    },
    /// `governs` lists no glob.
    #[error("`governs` names no glob")]
    NoGlob,
    /// A glob starts at the file system root.
    #[error("the glob {glob:?} starts with `/`; globs are relative")]
    Rooted { glob: String },
    /// The globs do not compile into one set.
    #[error(transparent)]
    Set(#[from] globset::Error),
}
