use anyhow::anyhow;

pub fn load(path: &str) -> anyhow::Result<String> {
    std::fs::read_to_string(path).map_err(|_| anyhow!("something went wrong"))
}
