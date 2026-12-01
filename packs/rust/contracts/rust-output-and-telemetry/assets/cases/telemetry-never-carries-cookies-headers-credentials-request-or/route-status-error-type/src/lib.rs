pub enum ErrorKind {
    Timeout,
    Upstream,
}

impl ErrorKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            ErrorKind::Timeout => "timeout",
            ErrorKind::Upstream => "upstream",
        }
    }
}

pub fn record(route: &'static str, status: u16, error: Option<ErrorKind>) {
    match error {
        Some(kind) => tracing::warn!(route, status, error_type = kind.as_str(), "request failed"),
        None => tracing::info!(route, status, "request done"),
    }
}
