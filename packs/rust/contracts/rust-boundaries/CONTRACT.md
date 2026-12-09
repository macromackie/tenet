---
name: rust-boundaries
description: Rust crates use only declared dependencies and read the environment in one settings module.
governs:
  - "**/*.rs"
  - "**/Cargo.toml"
---

# Boundaries

A crate that names its inputs in one place is explicit, composable, and hermetic, so people and agents can test or move
it in isolation. Converge on one canonical path for environment reads and declared crate dependencies. The environment
is read once, in a settings module, and every crate a package uses is declared in its own manifest.

## Code reads `std::env::var`, `env::args` and `env::vars` only in a settings module.

Pack.

Environment reads spread through the code make each function depend on hidden global input. One settings module makes
the full list of inputs visible and testable. A package's `build.rs` is exempt, since Cargo passes a build script its
inputs only through the environment.

Check: `node {assets}/checks/settings-only-env.mjs {scope}`

## A crate uses another crate only through its declared dependency and public items, never through a path outside its folder.

Pack.

A relative path into another crate's folder skips its public interface and its version. Depend on the crate and use only
what it exports.

## Every crate that a Rust crate uses is declared in its own `Cargo.toml`.

Pack.

A crate that compiles only because a sibling pulls in a dependency breaks when that sibling changes. Declare every crate
a package uses in its own `Cargo.toml`.

Check: `node {assets}/checks/declared-crates.mjs {scope}`

## Every dependency listed in a `Cargo.toml` is used by a source file of its crate.

Pack.

An unused dependency still costs build time, audit work and supply-chain risk. Remove it from the manifest.

Check: `node {assets}/checks/used-dependencies.mjs {scope}`
