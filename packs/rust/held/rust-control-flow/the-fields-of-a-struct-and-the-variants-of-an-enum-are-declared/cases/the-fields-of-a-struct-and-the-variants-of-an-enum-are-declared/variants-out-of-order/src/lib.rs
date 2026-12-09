pub enum Kind {
    Beta,
    Alpha(u8),
    Gamma { size: u8 },
}
