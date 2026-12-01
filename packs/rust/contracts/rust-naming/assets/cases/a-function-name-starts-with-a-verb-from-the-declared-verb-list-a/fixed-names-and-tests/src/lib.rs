use std::fmt;

pub struct Line {
    text: String,
}

impl fmt::Display for Line {
    fn fmt(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        write!(formatter, "{}", self.text)
    }
}

impl Iterator for Line {
    type Item = char;

    fn next(&mut self) -> Option<char> {
        self.text.pop()
    }
}

unsafe extern "C" {
    fn strlen(text: *const u8) -> usize;
}

fn main() {}

#[test]
fn empty_line_has_no_chars() {
    assert!(Line { text: String::new() }.next().is_none());
}
