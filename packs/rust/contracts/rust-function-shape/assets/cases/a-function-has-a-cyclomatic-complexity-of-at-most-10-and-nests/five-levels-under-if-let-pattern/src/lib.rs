pub struct Point {
    pub x: u32,
    pub y: u32,
}

pub fn deep(point: Point, flag: bool) -> u32 {
    let mut total = 0;

    if let Point { x, y } = point {
        if flag {
            if x > 1 {
                if y > 1 {
                    if x > y {
                        total += 1;
                    }
                }
            }
        }
    }

    total
}
