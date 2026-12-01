pub fn pick(flag: bool, count: u32) -> u32 {
    let base = if flag { 1 } else { 2 };
    let size = match count {
        0 => 1,
        _ => count,
    };
    let label = "return if match";

    // pick the larger
    if base > size {
        base
    } else if size > 100 {
        100 + label.len() as u32
    } else {
        size
    }
}

pub fn early(count: u32) -> u32 {
    let doubled = count * 2;
        
    return doubled;
}

pub fn one() -> u32 { return 1; }
