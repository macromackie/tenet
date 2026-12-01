use std::{env, error::Error, fs, path::PathBuf};

fn main() -> Result<(), Box<dyn Error>> {
    let out = PathBuf::from(env::var("OUT_DIR")?);
    fs::write(out.join("version.txt"), env!("CARGO_PKG_VERSION"))?;
    Ok(())
}
