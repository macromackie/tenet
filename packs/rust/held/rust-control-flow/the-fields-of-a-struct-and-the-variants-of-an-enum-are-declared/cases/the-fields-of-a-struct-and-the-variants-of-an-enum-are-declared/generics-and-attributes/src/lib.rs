use std::collections::HashMap;

pub struct Index {
    #[allow(dead_code)]
    pub by_name: HashMap<String, (u32, u32)>,
    /// The names in load order.
    pub(crate) names: Vec<String>,
    zeta: Option<(u8, u8)>,
}

pub struct Pair { pub a: u8, pub b: u8 }

pub struct Wrapper(pub u8, pub u8);

pub enum Kind { Alpha(u8, u8), Beta { b: u8, a: u8 }, Gamma = 3 }
