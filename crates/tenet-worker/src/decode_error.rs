/// Why a request or an event line does not decode. The message names the problem and where it
/// is, such as an unknown field or a protocol version other than 1.
#[derive(Clone, Debug, Eq, PartialEq, thiserror::Error)]
#[error("the JSON line does not decode: {problem:#}")]
pub struct DecodeError {
    pub problem: String,
}

impl From<serde_json::Error> for DecodeError {
    #[inline]
    fn from(error: serde_json::Error) -> Self {
        Self {
            problem: error.to_string(),
        }
    }
}
