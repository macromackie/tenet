use std::time::Duration;

pub const MAX_RETRIES: u32 = 3;
pub const TIMEOUT_SECS: u64 = 30;

pub struct Limits {
    pub limit_per_minute: u32,
    pub max_name: String,
    pub max_open_files: Option<usize>,
    pub request_timeout: Duration,
    pub timeout_millis: Option<u64>,
}
