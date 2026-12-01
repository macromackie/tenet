use super::Settings;
use std::collections::BTreeMap;
use std::env;

pub fn load() -> Settings {
    let values: BTreeMap<String, String> = env::vars().collect();

    Settings { debug: values["DEBUG"] == "1", host: values["HOST"].clone(), port: values["PORT"].parse().unwrap() }
}
