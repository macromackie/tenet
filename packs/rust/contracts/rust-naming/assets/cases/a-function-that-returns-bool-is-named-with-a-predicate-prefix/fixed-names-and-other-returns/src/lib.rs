pub struct Token {
    text: String,
}

impl PartialEq for Token {
    fn eq(&self, other: &Token) -> bool {
        self.text == other.text
    }
}

pub fn contains_digit(token: &Token) -> bool {
    token.text.chars().any(|letter| letter.is_ascii_digit())
}

pub fn matches_prefix(token: &Token, prefix: &str) -> bool {
    token.text.starts_with(prefix)
}

pub fn check(token: &Token) -> Result<bool, String> {
    Ok(contains_digit(token))
}

pub fn validate(token: &Token) -> String {
    format!("-> bool {}", token.text)
}
