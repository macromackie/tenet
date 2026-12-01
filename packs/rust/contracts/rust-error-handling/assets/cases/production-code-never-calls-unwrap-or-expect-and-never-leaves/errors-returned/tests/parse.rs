//! Parse tests. Run them with `cargo test`.

#[test]
fn parses_rent() {
    assert_eq!(ledger::parse_entry("rent;1200").unwrap().cents, 1_200);
}
