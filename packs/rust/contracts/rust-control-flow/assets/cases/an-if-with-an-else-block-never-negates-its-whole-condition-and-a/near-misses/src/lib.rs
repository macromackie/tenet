pub fn pick(ready: bool, other: bool, left: u32, right: u32) -> u32 {
    if !ready && other {
        return left;
    }

    if !ready {
        return right;
    }

    if left != right && other { left } else { right }
}

pub fn pairs(rows: &[Vec<u32>]) -> u32 {
    let mut total = 0;

    'outer: for row in rows {
        for value in row {
            if *value > 9 {
                total += value;
                continue 'outer;
            }
        }
    }

    total
}

pub fn note() -> &'static str {
    "if !x { 1 } else { 2 } continue;"
}
