pub fn pick(ready: bool, left: u32, right: u32) -> u32 {
    if !ready {
        right
    } else {
        left
    }
}
