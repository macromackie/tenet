pub fn pick(first: bool, ready: bool, left: u32, right: u32) -> u32 {
    if first {
        0
    } else {
        if !ready {
            right
        } else {
            left
        }
    }
}
