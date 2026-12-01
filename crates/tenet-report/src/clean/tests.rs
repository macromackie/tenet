use super::{clean_line, clean_source};

/// Covers `report: text-that-came-from-a-model-a-script-or-a-file-is-stripped-of`.
#[test]
fn strips_escapes_controls_and_bidi_overrides() {
    let text = "\u{1b}[31mred\u{1b}[0m \u{1b}]8;;https://x\u{7}link\u{1b}]8;;\u{1b}\\ \
                \u{202e}evil\u{7}\u{0}";
    assert_eq!(clean_line(text), "red link evil");
}

#[test]
fn keeps_line_breaks_only_where_asked() {
    assert_eq!(clean_line("one\ntwo\r\n\tthree"), "one two three");
}

#[test]
fn maps_source_columns_to_display_columns() {
    let (line, columns) = clean_source("\tx\u{1b}[1my  ");
    assert_eq!(line, "    xy");
    assert_eq!(columns, vec![0, 4, 5, 5, 5, 5, 5, 6, 7, 8]);
}
