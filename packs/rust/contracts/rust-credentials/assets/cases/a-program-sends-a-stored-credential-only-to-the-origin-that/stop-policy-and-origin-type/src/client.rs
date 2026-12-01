//! Authenticated requests.

use reqwest::{redirect::Policy, Client, Url};

pub struct Credentialed {
    home: Url,
    secret: String,
    client: Client,
}

impl Credentialed {
    pub fn connect(home: Url, secret: String) -> Self {
        let client = Client::builder().redirect(Policy::custom(|attempt| attempt.stop())).build().unwrap();
        Self { home, secret, client }
    }

    /// Fetch `target` with the stored secret.
    pub async fn fetch(&self, target: &Url) -> Result<String, Error> {
        let same_origin = target.scheme() == "https"
            && self.home.scheme() == "https"
            && target.host_str() == self.home.host_str()
            && target.port_or_known_default() == self.home.port_or_known_default();
        if !same_origin {
            return Err(Error::WrongOrigin);
        }

        let response = self.client.get(target.clone()).header("authorization", format!("Bearer {}", self.secret)).send().await?;

        Ok(response.text().await?)
    }
}
