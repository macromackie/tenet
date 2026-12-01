use serde::Serialize;

#[derive(Serialize)]
pub struct Count(pub usize);
