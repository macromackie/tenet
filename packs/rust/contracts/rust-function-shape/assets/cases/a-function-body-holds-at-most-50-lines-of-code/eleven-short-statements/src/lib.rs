pub struct Counter {
    total: u32,
}

impl Counter {
    pub fn tick(&mut self) -> u32 {
        let step_1 = 1;
        let step_2 = 2;
        let step_3 = 3;
        let step_4 = 4;
        let step_5 = 5;
        let step_6 = 6;
        let step_7 = 7;
        let step_8 = 8;
        let step_9 = 9;
        let step_10 = 10;
        self.total += step_1 + step_2;
        self.total
    }
}
