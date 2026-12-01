use serde::Serialize;
use std::fmt;

#[derive(Serialize)]
pub struct Point {
    pub x: u32,
}

impl fmt::Display for Point {
    fn fmt(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        write!(formatter, "{}", self.x)
    }
}
