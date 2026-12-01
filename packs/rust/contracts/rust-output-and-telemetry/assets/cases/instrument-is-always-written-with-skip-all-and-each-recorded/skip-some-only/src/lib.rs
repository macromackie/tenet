#[tracing::instrument(skip(password), fields(user = %name))]
pub fn login(name: &str, password: &str, remember: bool) -> bool {
    !password.is_empty() && remember
}
