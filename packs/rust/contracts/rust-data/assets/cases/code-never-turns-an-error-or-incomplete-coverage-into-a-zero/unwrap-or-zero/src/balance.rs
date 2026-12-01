//! Account balances.

pub trait Bank {
    fn read_balance(&self, account: u64) -> Result<u64, String>;
}

/// The balance of one account, in cents.
pub fn balance(bank: &dyn Bank, account: u64) -> u64 {
    bank.read_balance(account).unwrap_or(0)
}
