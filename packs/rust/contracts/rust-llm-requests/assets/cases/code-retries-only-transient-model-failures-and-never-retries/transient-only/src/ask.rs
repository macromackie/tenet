use modelkit::{Client, Error, Reply};

fn is_transient(error: &Error) -> bool {
    matches!(error, Error::Timeout | Error::RateLimited | Error::Server(_))
}

pub async fn ask(client: &Client, model: &str, prompt: &str) -> Result<Reply, Error> {
    let mut attempt = 0;

    loop {
        attempt += 1;

        match client.complete(model, prompt).await {
            Err(error) if is_transient(&error) && attempt < 3 => continue,
            other => return other,
        }
    }
}
