use serde::{Deserialize, Serialize};
use tenet_contracts::Answer;

use crate::{
    ClauseDecided,
    ContractEdit,
    Cost,
    DecodeError,
    Done,
    Funnel,
    Patch,
    Piece,
    Progress,
    QuestionAsked,
    ReceiptUpdate,
    Wrote,
};

/// One event line a worker writes, tagged by `event`.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case", tag = "event")]
pub enum Event {
    Answer(Answer),
    Clause(ClauseDecided),
    Contract(ContractEdit),
    Cost(Cost),
    Done(Done),
    Funnel(Funnel),
    Patch(Patch),
    Piece(Piece),
    Progress(Progress),
    Question(QuestionAsked),
    Receipt(ReceiptUpdate),
    Wrote(Wrote),
}

impl Event {
    /// Decodes one event line from raw bytes, refusing text that is not UTF-8.
    pub(crate) fn from_bytes(line: &[u8]) -> Result<Self, DecodeError> {
        Ok(serde_json::from_slice(line)?)
    }

    /// Decodes one event line, refusing unknown events and unknown fields.
    #[inline]
    pub fn from_line(line: &str) -> Result<Self, DecodeError> {
        Ok(serde_json::from_str(line)?)
    }
}
