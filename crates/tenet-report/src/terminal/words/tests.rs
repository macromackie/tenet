use super::{format_cost, format_duration, format_percent, wrap};

#[test]
fn formats_numbers_for_the_summary_line() {
    assert_eq!(format_cost(0.0), "$0");
    assert_eq!(format_cost(0.004), "$0.004");
    assert_eq!(format_cost(1.5), "$1.50");
    assert_eq!(format_duration(820), "820ms");
    assert_eq!(format_duration(1_240), "1.2s");
    assert_eq!(format_duration(125_000), "2m 05s");
    assert_eq!(format_percent(0.81), "81%");
}

#[test]
fn wraps_without_breaking_a_quoted_phrase() {
    let text = "No. A charge of 10.005 would refund 10.01, which breaks \"A refund never exceeds \
                its charge.\"";
    assert_eq!(
        wrap(text, 78),
        vec![
            "No. A charge of 10.005 would refund 10.01, which breaks",
            "\"A refund never exceeds its charge.\""
        ]
    );
}
