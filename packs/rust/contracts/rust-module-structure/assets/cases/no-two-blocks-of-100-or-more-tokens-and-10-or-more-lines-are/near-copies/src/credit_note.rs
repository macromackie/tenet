//! Credit notes.

/// The report of a credit note, with amounts counted down.
pub fn credit_note_report(lines: &[(String, u64, u64)], rate: u64) -> Vec<String> {
    let mut report = Vec::new();
    let mut net_total = 0;
    for (name, quantity, unit_price) in lines.iter().rev() {
        let net = quantity * unit_price;
        let tax = net * rate / 1000;
        net_total -= net + tax;
        report.push(format!("{name}: -{quantity} x {unit_price} = -{net} - {tax}"));
    }
    report.push(format!("credit total: {net_total}"));
    report.sort_by(|a, b| b.cmp(a));
    report.dedup();
    report
}
