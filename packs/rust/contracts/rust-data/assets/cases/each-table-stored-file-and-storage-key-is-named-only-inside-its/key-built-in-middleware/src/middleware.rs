//! Session middleware.

use redis::Commands;

pub fn user_of(conn: &mut redis::Connection, token: &str) -> Option<String> {
    conn.get(format!("session:{token}")).ok()
}
