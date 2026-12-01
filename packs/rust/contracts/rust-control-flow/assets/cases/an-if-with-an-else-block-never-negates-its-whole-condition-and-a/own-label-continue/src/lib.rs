pub fn sum(values: &[u32]) -> u32 {
    let mut total = 0;
    let mut index = 0;

    'scan: while index < values.len() {
        total += values[index];
        index += 1;
        continue 'scan;
    }

    total
}
