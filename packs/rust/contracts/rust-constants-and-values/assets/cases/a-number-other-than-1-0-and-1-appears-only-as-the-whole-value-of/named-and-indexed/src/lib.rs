pub const MAX_RETRIES: u32 = 5;
static GREETING_LEN: usize = 12;
pub const OFFSET: i32 = -40;

#[repr(u8)]
pub enum Level {
    Low = 10,
    High = 20,
}

pub fn pick(values: &[u32], pair: (u32, u32)) -> u32 {
    let first = values[0];
    let third = values[2];
    let tail = &values[3..];
    let step = if values.is_empty() { -1 } else { 1 };

    first + third + pair.1 + tail.len() as u32 + step as u32 + MAX_RETRIES + GREETING_LEN as u32
}
