//! Fetch the invoices of the current account.

use secrecy::{ExposeSecret, SecretString};

pub async fn list_invoices(config: &Config) -> Result<String, Error> {
    fetch_page(&config.billing_url, &config.billing_token).await
}

async fn fetch_page(url: &str, token: &SecretString) -> Result<String, Error> {
    send_get(url, token).await
}

async fn send_get(url: &str, token: &SecretString) -> Result<String, Error> {
    let request = reqwest::Client::new().get(url).header("authorization", format!("Bearer {}", token.expose_secret()));

    Ok(request.send().await?.text().await?)
}
