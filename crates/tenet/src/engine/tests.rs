//! The real adapter, before the engine lands.

use std::fs;

use super::WORKER_BUNDLE;

#[test]
fn the_committed_worker_bundle_is_embedded() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../worker/worker.bundle");
    assert_eq!(WORKER_BUNDLE, fs::read(path).unwrap().as_slice());
    assert!(!WORKER_BUNDLE.is_empty());
}
