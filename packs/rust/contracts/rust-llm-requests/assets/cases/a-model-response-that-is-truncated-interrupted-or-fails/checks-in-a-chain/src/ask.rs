use modelkit::{Client, StopReason};

#[derive(Debug)]
pub enum Failed {
    Interrupted,
    Truncated,
    Invalid,
}

pub async fn attempt(client: &Client, prompt: &str) -> Result<Vec<u32>, Failed> {
    let reply = client.complete("model", prompt).await.map_err(|_| Failed::Interrupted)?;

    if reply.stop_reason != StopReason::EndTurn {
        return Err(Failed::Truncated);
    }

    let numbers: Vec<u32> = serde_json::from_str(&reply.text).map_err(|_| Failed::Invalid)?;

    if numbers.is_empty() {
        return Err(Failed::Invalid);
    }

    Ok(numbers)
}
