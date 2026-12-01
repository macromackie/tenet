const PLAIN_OPENERS: [char; 3] = ['_', '.', '/'];
const DEFAULT_WIDTH: usize = 80;

pub struct Layout {
    pub width: usize,
    pub margin: usize,
}

pub fn read_header(bytes: &[u8]) -> Option<&[u8; 4]> {
    bytes.first_chunk::<4>()
}

pub fn build_layout() -> Layout {
    Layout { width: DEFAULT_WIDTH, margin: 2 }
}

pub fn is_opener(character: char) -> bool {
    PLAIN_OPENERS.contains(&character)
}
