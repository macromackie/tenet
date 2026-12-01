mod output;
mod report;

fn main() {
    output::progress("scanning");
    report::print_total();
}
