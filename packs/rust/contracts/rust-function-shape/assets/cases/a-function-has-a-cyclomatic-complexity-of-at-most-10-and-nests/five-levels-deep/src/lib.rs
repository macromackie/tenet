pub fn check(a: u32, b: u32, c: u32, d: u32, e: u32) -> bool {
    if a > 0 {
        if b > 0 {
            if c > 0 {
                if d > 0 {
                    if e > 0 {
                        return true;
                    }
                }
            }
        }
    }

    false
}
