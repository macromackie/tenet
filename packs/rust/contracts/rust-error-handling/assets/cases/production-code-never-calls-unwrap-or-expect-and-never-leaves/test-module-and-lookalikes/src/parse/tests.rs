use super::parse_entry;

#[test]
fn parses_rent() {
    assert_eq!(parse_entry("rent;1200").unwrap().cents, 1_200);
}
