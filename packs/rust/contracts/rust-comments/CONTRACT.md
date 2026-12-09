---
name: rust-comments
description: Rust comments and doc comments state reasons, follow one form and cover every public library item.
governs:
  - "**/*.rs"
---

# Comments

Comments say what the code cannot: why it is written this way. They follow one form, so a reader can trust them, and
every public item of a library says what it is for. Code examples belong in tests, not in comments.

## A comment never narrates change history, such as what the code used to do or when it changed.

Pack.

History belongs in version control, where it has dates and authors. A comment describes the code as it is now.

## A comment never names a repository contract, by number, name or path, or a review tool as the reason for behavior.

Pack.

A contract or a review tool is not a reason a reader can check. State the reason itself, such as the invariant or the
failure it prevents.

Check: `node {assets}/checks/contract-references.mjs {scope}`

## No comment contains a task marker such as `TODO`, `FIXME`, `XXX` or `HACK`.

Pack.

A task marker is a promise that no one tracks. Do the work, or file it where work is tracked.

Check: `node {assets}/checks/no-task-markers.mjs {scope}`

## A comment never numbers or letters a step, such as `// 4.` or `// (g)`.

Pack.

Numbered steps go stale when a step is added or removed, and they hint that the function wants to be split. Name the
step instead, or give it its own function.

Check: `node {assets}/checks/no-step-labels.mjs {scope}`

## A source file never carries a copyright or license notice such as a `Copyright` line or `SPDX-License-Identifier`.

Pack.

The license applies to the repository, and its file says so once. A notice in every file adds noise and goes stale.

Check: `node {assets}/checks/no-license-notices.mjs {scope}`

## A doc comment is prose and has no `# Errors`, `# Panics` or `# Examples` section, and `# Safety` is the only section.

Pack.

Error, panic and example sections repeat what the types and tests already say, and examples go stale. Write the doc
comment as prose. `# Safety` stays, because only prose can state an unsafe contract.

Check: `node {assets}/checks/doc-sections.mjs {scope}`

## Every comment is one or more sentences that start with a capital letter.

Pack.

One form makes comments read as prose, and a comment that starts in lower case is often a fragment or disabled code. A
comment may also start with inline code or an intra-doc link. Only the first line counts, because the next lines of a
comment continue its sentence.

Check: `node {assets}/checks/comment-capitals.mjs {scope}`

## Committed code never contains commented-out code, such as a disabled statement or an earlier implementation.

Pack.

Commented-out code is never compiled, so it rots and misleads. Version control keeps the old code.

## A file opens with a `//!` doc comment that summarizes it, and an executable file also says how to run it.

Pack.

The first lines of a file are where a reader looks to learn what it holds. A binary also says how to run it, because its
arguments are not visible from the code that calls it.

## Every `pub` item of a library crate has a doc comment.

Pack.

A public item without a doc comment leaves every caller to guess its contract. Attributes may sit between the doc
comment and the item. A `pub mod` is covered by a `//!` comment at the top of its file.

Check: `node {assets}/checks/public-docs.mjs {scope}`
