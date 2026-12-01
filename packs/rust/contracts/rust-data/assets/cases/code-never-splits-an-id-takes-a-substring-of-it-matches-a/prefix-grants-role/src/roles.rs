//! Roles.

pub enum Role {
    Admin,
    Member,
}

pub fn role_of(user_id: &str) -> Role {
    if user_id.starts_with("adm-") { Role::Admin } else { Role::Member }
}
