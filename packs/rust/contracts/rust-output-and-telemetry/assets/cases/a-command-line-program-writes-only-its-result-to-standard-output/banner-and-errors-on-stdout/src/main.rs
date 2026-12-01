mod output;

fn main() {
    output::banner();
    output::result("42");
    output::error("input had 3 bad rows");
}
