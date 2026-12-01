pub fn sign(value: i32) -> &'static str {
    if value < 0 {
        return "negative";
    } else {
        "non-negative"
    }
}
