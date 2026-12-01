fn main() {
    println!("{}", regex::Regex::new("[0-9]+").unwrap().is_match("1"));
}
