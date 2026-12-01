mod output;
mod report;

fn main() {
    output::progress("scanning");
    let total = report::total();
    output::result(&total.to_string());
}
