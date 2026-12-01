//! Starts the Node worker and speaks the job protocol.
//!
//! The CLI starts one worker process for each job, writes one request line to its standard
//! input, and reads event lines from its standard output until the worker ends with one `done`
//! event. The types here are the Rust side of `.contracts/worker-protocol/CONTRACT.md`.

extern crate alloc;

mod decode_error;
mod event;
mod events;
mod host;
mod job;
mod jobs;
mod node;
mod node_version;
mod request;
mod stage;
mod worker_error;

pub use decode_error::DecodeError;
pub use event::Event;
pub use events::{
    ClauseDecided,
    ClauseRef,
    ContractEdit,
    Cost,
    Done,
    ErrorCode,
    FailedCheck,
    Funnel,
    JobError,
    Patch,
    PatchFile,
    Piece,
    Progress,
    QuestionAsked,
    ReceiptUpdate,
    SplitPart,
    Wrote,
};
pub use host::Host;
pub use job::{DEFAULT_GRACE, RunningJob, Worker};
pub use jobs::{
    AskPayload,
    Asker,
    CheckPayload,
    ClauseSelection,
    ExaminePayload,
    FixPayload,
    FixTarget,
    Job,
    Payload,
    RequirePayload,
    SurveyPayload,
};
pub use node::{Node, find_node};
pub use node_version::{MINIMUM_NODE, NodeVersion};
pub use request::{PROTOCOL, Request};
pub use stage::install_bundle;
pub use worker_error::{Broken, WorkerError};
