use modelkit::{Client, Error, Reply};
use std::time::Duration;
use tokio::time::Instant;

const MAX_ATTEMPTS: u32 = 3;
const DEADLINE: Duration = Duration::from_secs(60);

/// What one request may spend: a number of attempts, all ending at one instant.
pub struct Budget {
    attempts: u32,
    until: Instant,
}

impl Budget {
    pub fn new() -> Self {
        Self { attempts: MAX_ATTEMPTS, until: Instant::now() + DEADLINE }
    }
}

pub fn client() -> Client {
    Client::builder().max_retries(0).build()
}

pub async fn ask(client: &Client, prompt: &str, budget: Budget) -> Result<Reply, Error> {
    let mut left = budget.attempts;

    loop {
        left -= 1;

        let outcome = match tokio::time::timeout_at(budget.until, client.complete(prompt)).await {
            Ok(done) => done,
            Err(_) => return Err(Error::Timeout),
        };

        match outcome {
            Err(error) if error.is_transient() && left > 0 => continue,
            other => return other,
        }
    }
}
