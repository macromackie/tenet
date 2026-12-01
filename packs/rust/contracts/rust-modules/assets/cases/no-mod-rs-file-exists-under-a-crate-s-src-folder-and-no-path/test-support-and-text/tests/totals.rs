//! Total tests. Run them with `cargo test`.

mod common;

#[test]
fn reads_the_fixture() {
    assert_eq!(common::TOTAL_CENTS, 1_250);
}
