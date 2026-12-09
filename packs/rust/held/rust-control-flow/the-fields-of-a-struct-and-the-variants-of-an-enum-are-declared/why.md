Held back because reordering Rust struct fields or enum variants changes `#[repr(C)]` FFI layout, `Drop` order (fields drop in declaration order), and derived `Ord`/`PartialOrd` semantics.
