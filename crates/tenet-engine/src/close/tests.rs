use super::render_spent_notice;

/// Covers `clause-state: every-clause-has-exactly-one-state-holds-violated-or-unverified`.
///
/// The notice of a spent budget names the amount with the digits it needs, so a budget under a
/// cent is not shown as `$0.00`.
#[test]
fn names_a_budget_under_a_cent_with_its_digits() {
    let notices =
        [0.004_f64, 0.000_5_f64, 0.5_f64, 5.0_f64].map(|budget| render_spent_notice(budget, &[]));
    let amounts: Vec<&str> = notices
        .iter()
        .filter_map(|notice| notice.split_whitespace().nth(3))
        .collect();
    assert_eq!(amounts, ["$0.004", "$0.0005", "$0.50", "$5.00"]);
}
