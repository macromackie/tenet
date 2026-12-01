//! The loop: selection, the verdict cache, jobs and the report.
//!
//! The binary opens a project with [`Engine::open`] and runs one command on it. A command that
//! needs a worker runs exactly one job, applies its events to disk as they arrive, and folds
//! everything into one [`tenet_report::Report`]. Nothing here prints.

extern crate alloc;

mod cancel;
mod close;
mod commands;
mod context;
mod engine;
mod environment;
mod failure;
mod fold;
mod git;
mod job;
mod outcome;
mod rates;
mod selection;
mod settle;
mod sink;
mod sources;
mod standing;
mod verdicts;
mod words;

pub use cancel::Cancel;
pub use engine::Engine;
pub use environment::Environment;
pub use sink::{Sink, Update};
pub use sources::Sources;
