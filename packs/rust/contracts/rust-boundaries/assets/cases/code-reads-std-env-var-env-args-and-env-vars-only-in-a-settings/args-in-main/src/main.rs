use std::env;

fn main() {
    let count = env::args().count();
    println!("{count}");
}
