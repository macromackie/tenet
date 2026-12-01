pub fn sum(values: &[u32]) -> u32 {
    let mut total = 0;

    for value in values {
        if *value == 0 {
            continue;
        } else if *value > 100 {
            total += 100;
        }
    }

    total
}
