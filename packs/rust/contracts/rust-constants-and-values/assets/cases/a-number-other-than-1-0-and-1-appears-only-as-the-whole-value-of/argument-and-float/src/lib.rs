use std::time::Duration;

pub fn wait() -> Duration {
    Duration::from_millis(250)
}

pub fn scale(value: f64) -> f64 {
    value * 0.75
}
