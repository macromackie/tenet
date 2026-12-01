//! Invoices and credit notes.

pub fn invoice_report(lines: &[(String, u64, u64)], rate: u64) -> Vec<String> {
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

// The credit note report.
pub fn credit_note_report(
    lines: &[(String, u64, u64)],
    rate: u64
) -> Vec<String> {
    let mut report = Vec::new(); // lines as text
    let mut net_total = 0;
    for (name, quantity, unit_price) in lines {
        let net = quantity * unit_price;
        let tax = net * rate / 100;
        // tax is added to the total
        net_total += net + tax;
        report.push(format!(
            "{name}: {quantity} x {unit_price} = {net} + {tax}"
        ));
    }
    report.push(format!("total: {net_total}"));
    report.sort();
    report.dedup();
    report
}
