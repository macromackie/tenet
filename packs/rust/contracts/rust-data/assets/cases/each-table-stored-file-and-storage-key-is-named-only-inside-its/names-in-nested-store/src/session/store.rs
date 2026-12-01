use redis::Commands;

pub fn load(conn: &mut redis::Connection, token: &str) -> Option<String> {
    conn.get(format!("session:{token}")).ok()
}
