use http::{Response, StatusCode};

pub fn not_found() -> Response<()> {
    Response::builder().status(StatusCode::NOT_FOUND).body(()).unwrap()
}

pub fn from_code(code: u16) -> StatusCode {
    StatusCode::from_u16(code).unwrap()
}
