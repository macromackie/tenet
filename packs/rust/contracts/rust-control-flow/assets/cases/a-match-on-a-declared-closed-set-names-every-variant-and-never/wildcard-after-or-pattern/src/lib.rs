pub enum Mode {
    Fast,
    Safe,
    Slow,
}

impl Mode {
    pub fn delay_ms(&self) -> u64 {
        match self {
            Self::Fast | Self::Safe => 10,
            _ => 500,
        }
    }
}
