//! One report for every document.

/// The lines of a document with tax, and its total.
pub fn report(lines: &[(String, u64, u64)], rate: u64) -> Vec<String> {
    let mut report = Vec::new();
    let mut net_total = 0;
    for (name, quantity, unit_price) in lines {
        let net = quantity * unit_price;
        let tax = net * rate / 100;
        net_total += net + tax;
        report.push(format!("{name}: {quantity} x {unit_price} = {net} + {tax}"));
    }
    report.push(format!("total: {net_total}"));
    report.sort();
    report.dedup();
    report
}
