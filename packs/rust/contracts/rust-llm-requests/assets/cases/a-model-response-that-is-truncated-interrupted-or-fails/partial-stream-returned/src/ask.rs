use modelkit::{Client, Error};

pub async fn answer(client: &Client, prompt: &str) -> Result<String, Error> {
    let mut stream = client.stream(prompt).await;
    let mut text = String::new();

    while let Some(chunk) = stream.next().await {
        match chunk {
            Ok(piece) => text.push_str(&piece),
            Err(_) => break,
        }
    }

    Ok(text)
}
