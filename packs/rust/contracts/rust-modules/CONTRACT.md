---
name: rust-modules
description: Rust modules are private children of their parent, snake_case, acyclic and narrow in visibility.
governs:
  - "**/*.rs"
---

# Modules

Each module below the crate root is a private child of its parent, and the crate root says what the crate exports. A
reader can then see the public interface in one file, and the compiler can report code that nothing uses.

## A child module below the crate root is declared with a private `mod name;`, never `pub mod`, `pub(crate) mod` or `pub(super) mod`.

Pack.

A private child keeps the parent in charge of what leaves it. The parent exports items with `pub use`, so the interface
is one list, and the module tree can change without breaking callers.

Check: `node {assets}/checks/private-child-modules.mjs {scope}`

## A library crate root holds only module declarations, re-exports, `extern crate` and attributes, and defines every other item in a module.

Pack.

A crate root that holds only declarations is a table of contents. Code in it has no module name to find it by, and it
grows without bound.

Check: `node {assets}/checks/library-root-items.mjs {scope}`

## The dependency graph between a crate's top-level modules is acyclic.

Pack.

A cycle means neither module can be understood or tested without the other. Move what both need into a third module that
both use.

## Every handwritten Rust file and directory below the package root is named in lower_snake_case.

Pack.

Cargo and rustc expect snake_case module names, and a mixed style makes paths hard to guess. The package folder itself
may use any case. Files outside a package are not checked.

Check: `node {assets}/checks/snake-case-paths.mjs {scope}`

## No `mod.rs` file exists under a crate's `src` folder, and no `#[path]` attribute names a module file.

Pack.

Many files named `mod.rs` are hard to tell apart in an editor, and `#[path]` hides where a module lives. Use `name.rs`
beside a `name/` folder. `tests/common/mod.rs` is outside `src` and is allowed.

Check: `node {assets}/checks/no-mod-rs.mjs {scope}`

## An item that the crate root does not export is never plain `pub`; it is `pub(crate)`, `pub(super)` or private.

Pack.

A plain `pub` item that the root does not export is unreachable from outside, so `pub` lies about its reach and the
unused-code lints cannot see it. Say what the reach really is.
