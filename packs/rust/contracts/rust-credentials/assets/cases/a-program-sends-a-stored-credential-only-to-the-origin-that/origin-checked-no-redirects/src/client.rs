//! Authenticated requests.

use reqwest::{redirect::Policy, Client, Url};

pub struct Session {
    issuer: Url,
    token: String,
    http: Client,
}

impl Session {
    pub fn new(issuer: Url, token: String) -> Self {
        let http = Client::builder().redirect(Policy::none()).build().unwrap();
        Self { issuer, token, http }
    }

    /// GET `url` with the stored token.
    pub async fn get(&self, url: Url) -> Result<String, Error> {
        if url.scheme() != "https" || url.origin() != self.issuer.origin() {
            return Err(Error::WrongOrigin);
        }

        Ok(self.http.get(url).bearer_auth(&self.token).send().await?.text().await?)
    }
}
