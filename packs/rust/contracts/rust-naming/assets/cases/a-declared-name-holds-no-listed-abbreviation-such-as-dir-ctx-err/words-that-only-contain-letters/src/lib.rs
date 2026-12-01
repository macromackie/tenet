use std::fmt;

pub struct Direction {
    pub numbers: Vec<u32>,
    pub terror_level: u32,
}

impl fmt::Display for Direction {
    fn fmt(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        write!(formatter, "dir ctx err msg cfg req {}", self.terror_level)
    }
}

pub fn count_required(requirement: &str, directions: &[Direction]) -> usize {
    // dir, ctx, err, msg, cfg, req
    let direct = requirement.len();

    directions.len() + direct
}
