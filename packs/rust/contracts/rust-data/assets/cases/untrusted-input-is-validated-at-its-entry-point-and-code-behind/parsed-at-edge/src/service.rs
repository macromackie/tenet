use crate::email::Email;

pub fn register(email: &Email) {
    println!("welcome {}", email.as_str());
}
