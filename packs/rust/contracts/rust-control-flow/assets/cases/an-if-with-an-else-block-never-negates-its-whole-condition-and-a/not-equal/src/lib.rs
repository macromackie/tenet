pub fn differs(left: &[u8], right: &[u8]) -> u32 {
    if left.len() != right.len() {
        1
    } else {
        0
    }
}
