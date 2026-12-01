pub struct Token {
    text: String,
}

impl Token {
    pub fn valid(&self) -> bool {
        !self.text.is_empty()
    }
}
