const PLAIN_OPENERS: [char; 3] = ['_', '.', '/'];

pub fn build_empty_header() -> [u8; 4] {
    [0_u8; 4]
}

pub fn is_opener(character: char) -> bool {
    PLAIN_OPENERS.contains(&character)
}
