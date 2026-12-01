//! Calls to the billing service.

use secrecy::{ExposeSecret, SecretString};

pub struct Billing {
    base: String,
    token: String,
    http: reqwest::Client,
}

impl Billing {
    pub fn new(base: String, token: SecretString) -> Self {
        Self { base, token: token.expose_secret().to_owned(), http: reqwest::Client::new() }
    }

    pub async fn invoices(&self) -> Result<String, reqwest::Error> {
        let url = format!("{}/invoices", self.base);

        self.http.get(url).bearer_auth(&self.token).send().await?.text().await
    }
}
