//! Tests of the worker crate: the protocol types, the staged bundle, the installed Node, and real
//! Node processes that run the fake workers in `tests/workers/` and hold each to the protocol.

mod environment;
mod failures;
mod fixtures;
mod node;
mod protocol;
mod settings;
mod stage;
#[cfg(target_os = "linux")]
mod stopping;
mod stream;
mod workers;
