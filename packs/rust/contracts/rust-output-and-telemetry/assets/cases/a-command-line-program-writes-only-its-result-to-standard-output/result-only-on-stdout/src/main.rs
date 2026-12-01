mod output;

fn main() {
    output::progress("reading input");
    output::result("42");
    output::error("input had 3 bad rows");
}
