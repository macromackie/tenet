//! Session storage.

use redis::Commands;

fn key(token: &str) -> String {
    format!("session:{token}")
}

pub fn load(conn: &mut redis::Connection, token: &str) -> redis::RedisResult<Option<String>> {
    conn.get(key(token))
}
