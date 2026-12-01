use modelkit::{Client, Error, Reply};

const MAX_ATTEMPTS: u32 = 3;

pub fn client() -> Client {
    Client::builder().max_retries(2).build()
}

pub async fn ask(client: &Client, prompt: &str) -> Result<Reply, Error> {
    let mut last = Error::Timeout;

    for _ in 0..MAX_ATTEMPTS {
        match client.complete(prompt).await {
            Ok(reply) => return Ok(reply),
            Err(error) if error.is_transient() => last = error,
            Err(error) => return Err(error),
        }
    }

    Err(last)
}
