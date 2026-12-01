pub struct Deep {
    pub value: u32,
}

pub struct Inner {
    pub deep: Deep,
}

pub struct Outer {
    pub inner: Inner,
}

pub fn score(values: &[u32], limit: u32, p: bool, q: bool) -> Outer {
    let text = "if for while && || => match";
    let make = || Outer { inner: Inner { deep: Deep { value: text.len() as u32 } } };
    let mut outer = make();
    // if for while match && ||
    for value in values {
        match *value {
            0 => {
                if limit > 0 {
                    outer.inner.deep.value += 1;
                }
            }
            1 => outer.inner.deep.value += 2,
            _ => {}
        }
    }
    while outer.inner.deep.value > 1000 {
        outer.inner.deep.value -= 1000;
    }
    if p && q {
        outer.inner.deep.value += 3;
    }
    if p || q {
        outer.inner.deep.value += 4;
    }
    outer
}
