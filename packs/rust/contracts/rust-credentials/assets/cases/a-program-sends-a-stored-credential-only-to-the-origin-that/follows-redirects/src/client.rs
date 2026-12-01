//! Authenticated requests.

use reqwest::{Client, Url};

pub struct Session {
    issuer: Url,
    token: String,
    http: Client,
}

impl Session {
    pub fn new(issuer: Url, token: String) -> Self {
        Self { issuer, token, http: Client::new() }
    }

    /// GET `url` with the stored token.
    pub async fn get(&self, url: Url) -> Result<String, Error> {
        if url.scheme() != "https" || url.origin() != self.issuer.origin() {
            return Err(Error::WrongOrigin);
        }

        Ok(self.http.get(url).bearer_auth(&self.token).send().await?.text().await?)
    }
}
