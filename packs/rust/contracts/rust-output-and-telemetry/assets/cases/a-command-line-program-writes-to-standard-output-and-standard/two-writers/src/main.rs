mod progress;
mod report;

fn main() {
    progress::tick(1);
    report::show(42);
}
