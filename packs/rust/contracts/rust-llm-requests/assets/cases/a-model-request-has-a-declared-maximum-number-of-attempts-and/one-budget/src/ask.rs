use modelkit::{Client, Error, Reply};
use std::time::Duration;

const MAX_ATTEMPTS: u32 = 3;
const DEADLINE: Duration = Duration::from_secs(60);

pub fn client() -> Client {
    Client::builder().max_retries(0).build()
}

pub async fn ask(client: &Client, prompt: &str) -> Result<Reply, Error> {
    tokio::time::timeout(DEADLINE, async {
        let mut last = Error::Timeout;

        for _ in 0..MAX_ATTEMPTS {
            match client.complete(prompt).await {
                Ok(reply) => return Ok(reply),
                Err(error) if error.is_transient() => last = error,
                Err(error) => return Err(error),
            }
        }

        Err(last)
    })
    .await
    .unwrap_or(Err(Error::Timeout))
}
