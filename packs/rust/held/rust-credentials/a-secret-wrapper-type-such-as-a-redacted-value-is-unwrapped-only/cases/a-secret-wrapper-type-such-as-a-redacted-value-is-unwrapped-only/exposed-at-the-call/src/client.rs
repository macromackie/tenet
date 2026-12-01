//! Calls to the billing service.

use secrecy::{ExposeSecret, SecretString};

pub struct Billing {
    base: String,
    token: SecretString,
    http: reqwest::Client,
}

impl Billing {
    pub async fn invoices(&self) -> Result<String, reqwest::Error> {
        let url = format!("{}/invoices", self.base);

        self.http.get(url).bearer_auth(self.token.expose_secret()).send().await?.text().await
    }
}
