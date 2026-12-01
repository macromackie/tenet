/// Why a value has the right fields but a shape the format forbids.
#[derive(Clone, Copy, Debug, Eq, PartialEq, thiserror::Error)]
pub enum ShapeError {
    #[error("a case has both `edits` and `tree`")]
    EditsAndTree,
    #[error("a case has neither `edits` nor `tree`")]
    NoEditsOrTree,
    #[error("`surface` is \"all\" or a list of globs")]
    Surface,
}
