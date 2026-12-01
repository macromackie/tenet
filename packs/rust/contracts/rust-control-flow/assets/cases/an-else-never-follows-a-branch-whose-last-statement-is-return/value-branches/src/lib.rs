pub fn sign(value: i32) -> &'static str {
    if value < 0 { "negative" } else { "non-negative" }
}

pub fn pick(a: bool, b: bool, text: Option<u32>) -> u32 {
    let Some(base) = text else {
        return 0;
    };

    if a {
        if b {
            return 1;
        }
        base
    } else {
        let note = "return";
        note.len() as u32
    }
}
