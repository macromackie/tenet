---
name: rust-toolchain
description: Rust workspaces pin the toolchain, commit the lockfile, share lints and document unsafe code.
governs:
  - "**/Cargo.toml"
  - "**/Cargo.lock"
  - "**/rust-toolchain.toml"
  - "**/*.rs"
---

# Toolchain

A Rust build gives the same result on every machine: the toolchain is pinned, the lockfile is committed and one lint
table covers every crate. A lint is silenced only for a stated reason, and unsafe code says why it is sound.

## Every `Cargo.toml` workspace root with dependencies has a `Cargo.lock` committed beside it.

Pack.

Without the lockfile, each build resolves dependencies anew and can pick up a broken release. A package outside any
workspace is its own root.

Check: `node {assets}/checks/lockfile.mjs {scope}`

## The workspace lint table sets the Clippy groups `all`, `pedantic`, `nursery` and `cargo` to `deny`, and a comment gives the reason for each lint it allows.

Pack.

Strict groups catch real bugs, and a lint that is allowed without a reason cannot be weighed later. The comment sits on
the line of the lint or right above it.

Check: `node {assets}/checks/clippy-groups.mjs {scope}`

## An `#[allow]` or `#[expect]` attribute names its lint and gives a `reason`.

Pack.

A suppression without a reason cannot be reviewed, and one without a lint name silences nothing or everything. Prefer
`#[expect]`, which fails when the lint no longer fires.

Check: `node {assets}/checks/lint-reasons.mjs {scope}`

## No `#![allow(...)]` or `#![expect(...)]` inner attribute silences a lint for a whole module or crate.

Pack.

A module-wide suppression hides every future instance of the lint, not just the one that was reviewed. Put the attribute
on the item that needs it.

Check: `node {assets}/checks/no-inner-allow.mjs {scope}`

## The workspace denies `unreachable_pub`, `multiple_inherent_impl`, `partial_pub_fields` and `field_scoped_visibility_modifiers` in its lint table.

Pack.

These lints keep visibility honest: each `pub` is reachable, each type has one `impl` block, and a struct's fields are
all public or all private. A denied `restriction` group counts, unless the lint is allowed again.

Check: `node {assets}/checks/visibility-lints.mjs {scope}`

## The repository pins its Rust toolchain to a version in `rust-toolchain.toml`, and every workspace member sets `lints.workspace = true`.

Pack.

A pinned version makes every machine build with the same compiler, so `stable` is not a pin. The file sits beside the
workspace root or in a folder above it. Members that inherit the workspace lints cannot drift from them.

Check: `node {assets}/checks/pinned-toolchain.mjs {scope}`

## A member crate declares a shared dependency's version once, in `[workspace.dependencies]`, and references it with `workspace = true`.

Pack.

One version per dependency, declared at the root, keeps members from building two copies of a crate. A crate that two
members each give a version of is shared, and belongs in `[workspace.dependencies]`.

Check: `node {assets}/checks/workspace-dependencies.mjs {scope}`

## Each `unsafe` block has a `// SAFETY:` comment above it and each `unsafe fn` has a `# Safety` doc section.

Pack.

The comment states why the block upholds the rules the compiler cannot check. The doc section tells callers of an
`unsafe fn` what they must uphold.

Check: `node {assets}/checks/unsafe-safety.mjs {scope}`

## Tests that need network access, credentials or paid services are kept out of the default `cargo test` run.

Pack.

A default run that needs the network or a paid account fails on a laptop and in CI for reasons unrelated to the change.
Gate those tests with `#[ignore]` or a feature.
