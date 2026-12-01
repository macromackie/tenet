pub fn describe(value: Option<u32>) -> String {
    let fallback = String::from("none");

    match value {
        Some(count) if count > 0 => format!("{count}"),
        _ => fallback,
    }
}

pub fn first_even(values: &[u32]) -> Option<u32> {
    for value in values {
        if value % 2 == 0 {
            return Some(*value);
        }
    }

    None
}
