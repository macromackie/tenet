use std::time::Duration;

pub struct Limits {
    pub limit_bytes: usize,
    pub max_retries: u32,
    pub read_timeout: Duration,
    pub timeout_ms: u64,
}
