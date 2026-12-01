use modelkit::{Client, Error, Reply};

async fn retry_if<T, F: AsyncFnMut() -> Result<T, Error>>(times: usize, mut call: F) -> Result<T, Error> {
    let mut result = call().await;

    for _ in 1..times {
        match &result {
            Err(error) if error.status() == Some(429) || error.is_timeout() || error.status().is_some_and(|code| code >= 500) => result = call().await,
            _ => break,
        }
    }

    result
}

pub async fn summarize_all(client: &Client, model: &str, documents: &[String]) -> Result<Vec<Reply>, Error> {
    let mut replies = Vec::new();

    for document in documents {
        replies.push(retry_if(3, async || client.complete(model, document).await).await?);
    }

    Ok(replies)
}
