#[cfg(target_pointer_width = "64")]
const WIDTH: usize = 0x40;

pub struct Limits;

impl Limits {
    pub const RETRIES: u32 = 5;
}

#[repr(u8)]
#[derive(Clone, Copy)]
pub enum Level {
    Low = 10,
    High = 0x14,
}

pub fn pick(values: &[u32], pair: (u32, u32)) -> u32 {
    const OFFSET: i32 = -40;
    let note = "retry 3 times, 0.75 of 250";
    let tail = &values[3..];
    let ratio = 1.0 + 0.0;
    let one = 1u8;
    let step = if values.is_empty() { -1i32 } else { 1_i32 };

    let _ = (note, ratio, OFFSET, WIDTH, Level::Low);

    values[0] + values[2] + pair.1 + tail.len() as u32 + step as u32 + Limits::RETRIES + u32::from(one)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks() {
        assert_eq!(pick(&[1, 2, 3, 4], (5, 6)), 42);
    }
}
