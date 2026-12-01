use modelkit::{Client, Error};

const MODELS: [&str; 2] = ["small", "large"];

pub async fn classify(client: &Client, prompt: &str) -> Result<String, Error> {
    let mut text = String::new();

    for model in MODELS {
        text = client.complete(model, prompt).await?.text;

        if text != "unknown" {
            break;
        }
    }

    Ok(text)
}
