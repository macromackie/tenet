pub struct User {
    pub email: String,
}

pub fn record(user: &User, error: &std::io::Error) {
    tracing::error!(user_email = %user.email, error = %error, "login failed");
}
