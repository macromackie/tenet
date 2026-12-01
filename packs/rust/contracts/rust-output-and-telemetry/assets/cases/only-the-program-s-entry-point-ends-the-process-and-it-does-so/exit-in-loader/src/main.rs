mod config;

fn main() {
    let text = config::load("app.toml");
    println!("{}", text.len());
}
