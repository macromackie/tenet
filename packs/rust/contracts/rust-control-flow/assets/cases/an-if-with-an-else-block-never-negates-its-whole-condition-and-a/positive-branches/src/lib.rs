pub fn pick(ready: bool, left: u32, right: u32) -> u32 {
    if ready {
        left
    } else {
        right
    }
}

pub fn count(values: &[u32]) -> u32 {
    let mut total = 0;

    for value in values {
        if *value == 0 {
            continue;
        }

        total += value;
    }

    total
}
