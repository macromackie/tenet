pub fn classify(values: &[u32], flag: bool, other: bool) -> u32 {
    let mut total = 0;

    for value in values {
        match value {
            0 => total += 1,
            1 => total += 2,
            2 => total += 3,
            3 => total += 4,
            4 => total += 5,
            _ => total += 6,
        }
    }

    if flag && other {
        total += 1;
    }

    if flag || other {
        total += 2;
    }

    total
}
