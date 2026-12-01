use std::collections::HashMap;

/// A worker built from the lines of a settings file.
pub struct Worker {
    settings: HashMap<String, String>,
}

impl Worker {
    pub fn from_file(text: &str) -> Self {
        let settings = text.lines().filter_map(|line| line.split_once('=')).map(|(key, value)| (key.to_owned(), value.to_owned())).collect();

        Self { settings }
    }

    pub fn retry_delay_ms(&self) -> u64 {
        self.settings["retry_delay_ms"].parse().unwrap()
    }

    pub fn max_retries(&self) -> u32 {
        self.settings["max_retries"].parse().unwrap()
    }
}
