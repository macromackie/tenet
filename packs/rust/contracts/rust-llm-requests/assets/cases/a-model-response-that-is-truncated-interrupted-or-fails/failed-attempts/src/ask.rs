use modelkit::{Client, StopReason};

pub enum Attempt {
    Answer(Vec<u32>),
    Failed(&'static str),
}

pub async fn attempt(client: &Client, prompt: &str) -> Attempt {
    let mut stream = client.stream(prompt).await;
    let mut text = String::new();

    while let Some(chunk) = stream.next().await {
        match chunk {
            Ok(piece) => text.push_str(&piece),
            Err(_) => return Attempt::Failed("stream interrupted"),
        }
    }

    if stream.stop_reason() != StopReason::EndTurn {
        return Attempt::Failed("reply truncated");
    }

    match serde_json::from_str::<Vec<u32>>(&text) {
        Ok(numbers) if !numbers.is_empty() => Attempt::Answer(numbers),
        _ => Attempt::Failed("reply failed validation"),
    }
}
