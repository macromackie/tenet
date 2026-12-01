mod output;

use output::Kind;

fn main() {
    output::emit(Kind::Progress, "reading input");
    output::emit(Kind::Result, "42");
    output::emit(Kind::Failure, "input had 3 bad rows");
}
