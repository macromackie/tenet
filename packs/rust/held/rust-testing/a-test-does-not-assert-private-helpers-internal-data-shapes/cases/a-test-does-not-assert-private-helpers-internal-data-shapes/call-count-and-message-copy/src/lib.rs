//! Currency conversion with a rate source.

/// Euro cents for `cents` of `code`, asking `source` for the rate.
pub fn to_euro(source: &mut impl FnMut(&str) -> Option<u64>, code: &str, cents: u64) -> Result<u64, String> {
    let rate = source(code).ok_or_else(|| format!("no rate for {code}"))?;
    Ok((cents * rate + 500_000) / 1_000_000)
}

#[cfg(test)]
mod tests {
    use super::to_euro;

    #[test]
    fn asks_the_source_once() {
        let mut calls = 0;
        let mut source = |_: &str| {
            calls += 1;
            Some(920_000)
        };
        assert_eq!(to_euro(&mut source, "USD", 1000), Ok(920));
        assert_eq!(calls, 1);
    }

    #[test]
    fn unknown_code_message() {
        let mut source = |_: &str| None;
        assert_eq!(to_euro(&mut source, "USD", 1000), Err("no rate for USD".to_string()));
    }
}
