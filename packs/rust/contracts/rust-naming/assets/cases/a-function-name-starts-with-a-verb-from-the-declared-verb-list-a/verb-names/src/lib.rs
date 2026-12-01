pub struct Line {
    text: String,
}

impl Line {
    pub fn new(text: String) -> Line {
        Line { text }
    }

    pub fn from_text(text: &str) -> Line {
        Line::new(text.to_string())
    }

    pub fn as_str(&self) -> &str {
        &self.text
    }

    pub fn into_parts(self) -> Vec<String> {
        self.text.split(' ').map(String::from).collect()
    }

    pub fn is_empty(&self) -> bool {
        self.text.is_empty()
    }

    pub fn parse_number(&self) -> u32 {
        self.text.parse().unwrap()
    }
}

pub fn build_report(lines: &[Line]) -> String {
    lines.iter().map(Line::as_str).collect()
}
