/// An email address that passed validation.
pub struct Email(String);

impl Email {
    pub fn parse(raw: &str) -> Result<Self, &'static str> {
        match raw.split_once('@') {
            Some((name, host)) if !name.is_empty() && host.contains('.') => Ok(Self(raw.to_owned())),
            _ => Err("not an email address"),
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}
