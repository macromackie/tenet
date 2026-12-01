//! Gateway tokens.

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// The bytes of a standard base64 token.
pub fn decode_token(token: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut bits = 0u32;
    let mut count = 0;
    for symbol in token.bytes().filter(|symbol| *symbol != b'=') {
        let value = ALPHABET.iter().position(|letter| *letter == symbol)? as u32;
        bits = bits << 6 | value;
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push((bits >> count) as u8);
            bits &= (1 << count) - 1;
        }
    }
    Some(bytes)
}

/// The label of a token.
pub fn label(token: &str) -> String {
    url::form_urlencoded::byte_serialize(token.as_bytes()).collect()
}
