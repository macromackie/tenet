pub enum Level {
    Debug,
    Info,
    Warn,
}

pub fn rank(level: Level) -> u8 {
    use Level::*;

    match level {
        Debug => 0,
        Info | Warn => level_number(&level),
    }
}

fn level_number(level: &Level) -> u8 {
    match level {
        Level::Info => 1,
        Level::Warn => 2,
        Level::Debug => 0,
    }
}

pub fn is_success(code: u16) -> bool {
    match code {
        200..=299 => true,
        _ => false,
    }
}
