use std::path::PathBuf;

use serde::{Deserialize, Serialize, Serializer};
use serde_json::Value;
use tenet_contracts::{Contract, Settings, SettledBy};

use crate::{ClauseSelection, DecodeError, Job, Payload};

/// The only protocol version this crate speaks.
pub const PROTOCOL: u64 = 1;

/// Why a decoded request has the right fields but a value the protocol refuses.
#[derive(Debug, thiserror::Error)]
enum RequestShape {
    #[error("the `payload` of a {:?} request is wrong: {problem:#}", .job.name())]
    Payload {
        job: Job,
        problem: serde_json::Error,
    },
    #[error(
        "the request has protocol version {found:?}, and this Tenet speaks only version \
         {PROTOCOL:?}"
    )]
    Protocol { found: u64 },
}

/// The one request line the CLI writes to a worker. On the wire it also carries `protocol: 1`
/// and `job`, which is the variant of `payload`.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(try_from = "RawRequest")]
pub struct Request {
    pub contracts: Vec<Contract>,
    pub payload: Payload,
    pub root: PathBuf,
    pub settings: Settings,
    pub state_directory: PathBuf,
}

impl Request {
    /// Tells whether the job may call a model, so the worker needs the model key. Only a `check`
    /// whose every clause the receipt settles by script needs none.
    #[inline]
    #[must_use]
    pub fn can_call_model(&self) -> bool {
        match &self.payload {
            Payload::Check(check) => !self.is_settled_by_script(&check.clauses),
            Payload::Ask(_)
            | Payload::Examine(_)
            | Payload::Fix(_)
            | Payload::Improve(_)
            | Payload::Require(_)
            | Payload::Scan(_) => true,
        }
    }

    /// Decodes one request from JSON, refusing unknown fields and any protocol version but 1.
    #[inline]
    pub fn from_json(text: &str) -> Result<Self, DecodeError> {
        Ok(serde_json::from_str(text)?)
    }

    /// Tells whether the receipt of each selected contract settles each selected clause by
    /// script.
    fn is_settled_by_script(&self, selection: &ClauseSelection) -> bool {
        selection.iter().all(|(name, ids)| {
            self.contracts
                .iter()
                .find(|contract| contract.name == *name)
                .is_some_and(|contract| is_contract_settled_by_script(contract, ids))
        })
    }

    /// Encodes the request as one JSON line, ending in a newline.
    #[inline]
    pub fn to_line(&self) -> Result<String, DecodeError> {
        let mut line = serde_json::to_string(self)?;
        line.push('\n');
        Ok(line)
    }
}

impl Serialize for Request {
    #[inline]
    fn serialize<Encoder>(&self, serializer: Encoder) -> Result<Encoder::Ok, Encoder::Error>
    where
        Encoder: Serializer,
    {
        WireRequest {
            contracts: &self.contracts,
            job: self.payload.to_job(),
            payload: &self.payload,
            protocol: PROTOCOL,
            root: &self.root,
            settings: &self.settings,
            state_directory: &self.state_directory,
        }
        .serialize(serializer)
    }
}

impl TryFrom<RawRequest> for Request {
    type Error = RequestShape;

    #[inline]
    fn try_from(raw: RawRequest) -> Result<Self, Self::Error> {
        if raw.protocol != PROTOCOL {
            return Err(RequestShape::Protocol {
                found: raw.protocol,
            });
        }

        let payload = Payload::decode(raw.job, raw.payload).map_err(|problem| {
            RequestShape::Payload {
                job: raw.job,
                problem,
            }
        })?;
        Ok(Self {
            contracts: raw.contracts,
            payload,
            root: raw.root,
            settings: raw.settings,
            state_directory: raw.state_directory,
        })
    }
}

/// Tells whether the receipt of `contract` settles each of the clauses `ids` by script.
fn is_contract_settled_by_script(contract: &Contract, ids: &[String]) -> bool {
    contract.receipt.as_ref().is_some_and(|receipt| {
        ids.iter().all(|id| {
            receipt
                .clauses
                .get(id)
                .is_some_and(|entry| entry.settled_by == SettledBy::Script)
        })
    })
}

/// A request as it is read, before its payload is decoded by its job.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawRequest {
    contracts: Vec<Contract>,
    job: Job,
    payload: Value,
    protocol: u64,
    root: PathBuf,
    settings: Settings,
    #[serde(rename = "state_dir")]
    state_directory: PathBuf,
}

/// A request as it is written.
#[derive(Serialize)]
struct WireRequest<'request> {
    contracts: &'request [Contract],
    job: Job,
    payload: &'request Payload,
    protocol: u64,
    root: &'request PathBuf,
    settings: &'request Settings,
    #[serde(rename = "state_dir")]
    state_directory: &'request PathBuf,
}
