mod answer;
mod hash;
mod lines;
mod names;
mod one_or_many;
mod problem;
mod shape_error;
mod slug;
mod terms;

pub use answer::{Answer, Evidence};
pub use hash::{hash_bytes, hash_file, hash_files, hash_set, hash_text};
pub(crate) use lines::{Line, find_line_column, slice_lines, split_lines};
pub(crate) use names::is_pack;
pub use names::{NAME_CHARACTERS, is_name};
pub(crate) use one_or_many::OneOrMany;
pub use problem::Problem;
pub use shape_error::ShapeError;
pub use slug::{CLAUSE_ID_CHARACTERS, derive_clause_id};
pub use terms::{
    AskedBy,
    CaseKind,
    DecidedBy,
    ExamBy,
    Expected,
    Kind,
    PieceKind,
    QuestionKind,
    Reason,
    Reshape,
    Role,
    SettledBy,
    State,
    Verdict,
};
