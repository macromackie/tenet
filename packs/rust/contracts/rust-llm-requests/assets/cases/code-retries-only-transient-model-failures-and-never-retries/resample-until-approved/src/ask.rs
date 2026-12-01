use modelkit::{Client, Error};

pub async fn review(client: &Client, model: &str, prompt: &str) -> Result<String, Error> {
    for _ in 0..5 {
        let reply = client.complete(model, prompt).await?;

        if reply.text.trim() == "approved" {
            return Ok(reply.text);
        }
    }

    Ok(String::from("rejected"))
}
