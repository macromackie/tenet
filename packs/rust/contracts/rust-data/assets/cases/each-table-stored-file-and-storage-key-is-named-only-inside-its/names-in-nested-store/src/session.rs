//! Sessions: routes and types.

mod store;

pub const ROUTE: &str = "/session";

pub struct Session {
    pub user: String,
}

pub fn current(conn: &mut redis::Connection, token: &str) -> Option<Session> {
    store::load(conn, token).map(|user| Session { user })
}
