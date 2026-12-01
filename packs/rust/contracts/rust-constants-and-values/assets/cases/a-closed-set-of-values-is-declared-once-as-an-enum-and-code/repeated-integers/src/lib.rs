pub fn delay_ms(mode: u8) -> u64 {
    match mode {
        1 => 0,
        2 => 250,
        3 => 1000,
        _ => 0,
    }
}

pub fn name(mode: u8) -> &'static str {
    if mode == 1 {
        "fast"
    } else if mode == 2 {
        "steady"
    } else {
        "slow"
    }
}
