//! Fetch the invoices of the current account.

use secrecy::{ExposeSecret, SecretString};

pub async fn list_invoices(config: &Config) -> Result<String, Error> {
    let token = config.billing_token.expose_secret();

    fetch_page(&config.billing_url, token).await
}

async fn fetch_page(url: &str, token: &str) -> Result<String, Error> {
    send_get(url, token).await
}

async fn send_get(url: &str, token: &str) -> Result<String, Error> {
    Ok(reqwest::Client::new().get(url).bearer_auth(token).send().await?.text().await?)
}
