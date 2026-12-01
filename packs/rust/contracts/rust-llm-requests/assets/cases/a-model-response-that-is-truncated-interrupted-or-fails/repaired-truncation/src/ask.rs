use modelkit::{Client, Error, StopReason};

pub async fn numbers(client: &Client, prompt: &str) -> Result<Vec<u32>, Error> {
    let reply = client.complete("model", prompt).await?;
    let mut text = reply.text;

    if reply.stop_reason == StopReason::MaxTokens {
        text.push_str("]");
    }

    Ok(serde_json::from_str(&text).unwrap_or_default())
}
