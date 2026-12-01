use serde::Serialize;
use std::collections::BTreeMap;
use self::inner::Level;

#[derive(Serialize)]
pub struct Settings {
    pub values: BTreeMap<String, String>,
    pub level: Level,
}

mod inner {
    use serde::Serialize;

    #[derive(Serialize)]
    pub enum Level {
        Low,
    }
}
