use serde::Deserialize;

/// An email address that passed validation.
#[derive(Deserialize)]
#[serde(try_from = "String")]
pub struct Email(String);

impl TryFrom<String> for Email {
    type Error = &'static str;

    fn try_from(raw: String) -> Result<Self, Self::Error> {
        let valid = raw.split_once('@').is_some_and(|(name, host)| !name.is_empty() && host.contains('.'));

        if valid { Ok(Self(raw)) } else { Err("not an email address") }
    }
}

impl Email {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
