use modelkit::{Client, Error, Reply};
use std::time::Duration;

const MAX_ATTEMPTS: u32 = 3;

pub fn client() -> Client {
    Client::builder().max_retries(0).build()
}

pub async fn ask(client: &Client, prompt: &str) -> Result<Reply, Error> {
    let mut last = Error::Timeout;

    for _ in 0..MAX_ATTEMPTS {
        match tokio::time::timeout(Duration::from_secs(30), client.complete(prompt)).await {
            Ok(Ok(reply)) => return Ok(reply),
            Ok(Err(error)) if !error.is_transient() => return Err(error),
            Ok(Err(error)) => last = error,
            Err(_) => last = Error::Timeout,
        }
    }

    Err(last)
}
