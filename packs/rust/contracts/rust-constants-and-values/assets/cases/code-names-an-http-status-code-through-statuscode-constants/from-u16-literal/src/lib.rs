use http::StatusCode;

pub fn not_found() -> StatusCode {
    StatusCode::from_u16(404).unwrap()
}
