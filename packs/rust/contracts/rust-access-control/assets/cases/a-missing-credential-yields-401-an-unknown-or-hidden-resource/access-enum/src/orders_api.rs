//! Read and cancel orders through the API.

use axum::http::StatusCode;

/// What a principal may do with one order.
pub enum Access {
    Anonymous,
    Hidden,
    ReadOnly,
    Writable,
}

/// The status of a read: 401 without a session, the same 404 for a missing or hidden order.
pub const fn read_status(access: &Access) -> Result<(), StatusCode> {
    match access {
        Access::Anonymous => Err(StatusCode::UNAUTHORIZED),
        Access::Hidden => Err(StatusCode::NOT_FOUND),
        Access::ReadOnly | Access::Writable => Ok(()),
    }
}

/// The status of a cancel: as for a read, and 403 for an order the principal only sees.
pub const fn cancel_status(access: &Access) -> Result<(), StatusCode> {
    match access {
        Access::Anonymous => Err(StatusCode::UNAUTHORIZED),
        Access::Hidden => Err(StatusCode::NOT_FOUND),
        Access::ReadOnly => Err(StatusCode::FORBIDDEN),
        Access::Writable => Ok(()),
    }
}

/// The access of a principal to an order. A missing order is `Hidden`, the same as one the
/// principal cannot see.
pub fn access_of(has_session: bool, order_exists: bool, can_see: bool, can_cancel: bool) -> Access {
    match (has_session, order_exists && can_see, can_cancel) {
        (false, _, _) => Access::Anonymous,
        (true, false, _) => Access::Hidden,
        (true, true, false) => Access::ReadOnly,
        (true, true, true) => Access::Writable,
    }
}
