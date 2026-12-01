//! Session middleware.

use crate::store;

pub fn user_of(conn: &mut redis::Connection, token: &str) -> Option<String> {
    store::load(conn, token).ok().flatten()
}
