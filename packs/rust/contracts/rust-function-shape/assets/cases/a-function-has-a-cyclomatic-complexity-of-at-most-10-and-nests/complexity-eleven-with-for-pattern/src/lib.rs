pub struct Point {
    pub x: u32,
    pub y: u32,
}

pub fn classify(points: &[Point], flag: bool, other: bool) -> u32 {
    let mut total = 0;

    for &Point { x, y } in points {
        match x + y {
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
