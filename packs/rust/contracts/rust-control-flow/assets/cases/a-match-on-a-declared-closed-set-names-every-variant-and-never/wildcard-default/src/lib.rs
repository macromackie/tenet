pub enum Level {
    Debug,
    Info,
    Warn,
}

pub fn rank(level: Level) -> u8 {
    match level {
        Level::Debug => 0,
        _ => 1,
    }
}
