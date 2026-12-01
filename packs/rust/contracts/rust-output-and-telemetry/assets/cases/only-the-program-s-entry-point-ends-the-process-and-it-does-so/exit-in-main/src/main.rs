mod config;

#[derive(Clone, Copy)]
enum Status {
    Ok = 0,
    Failed = 1,
    Usage = 2,
}

fn main() {
    let status = match config::load("app.toml") {
        Ok(_) => Status::Ok,
        Err(config::Error::Missing) => Status::Usage,
        Err(config::Error::Invalid) => Status::Failed,
    };

    std::process::exit(status as i32);
}
