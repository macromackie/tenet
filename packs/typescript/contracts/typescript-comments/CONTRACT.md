---
name: typescript-comments
description: TypeScript comments state reasons, follow one form and never name contracts or hold task markers.
governs:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "!**/*.d.ts"
  - "!**/*.d.mts"
  - "!**/*.d.cts"
---

# Comments

A comment is worth keeping when it says what the code cannot. These clauses keep comments to reasons, in one plain form,
free of history, markers and pointers to review tools.

## A comment never names a repository contract, by number, name or path, or a review tool as the reason for behavior.

Pack.

A contract or a review tool is a reason to write the code, not a reason the code behaves as it does, and the reference
goes stale when the contract is renamed. State the real reason in the comment. A one-word contract name such as
`sandbox` is also a plain word, so it names the contract only next to the word "contract", and not after "a" or "one".
A test may cite the clause it proves in a comment that starts with `Clause`.

Check: `node {assets}/checks/contract-references.mjs {scope}`

## A comment never narrates change history, such as what the code used to do or when it changed.

Pack.

History belongs to version control, where it has dates and authors. A comment describes the code as it is.

## A comment never describes a value's shape that a type or schema can declare.

Pack.

A type is checked by the compiler and a comment is not, so a comment that lists fields drifts from the truth. Declare
the shape as a type or schema.

## No comment contains a task marker such as `TODO`, `FIXME`, `XXX` or `HACK`.

Pack.

A task marker is a promise nobody tracks. File the work in the tracker and leave the code as it is.

Check: `node {assets}/checks/task-markers.mjs {scope}`

## A comment never numbers or letters a step, such as `// 4.` or `// (g)`.

Pack.

Step numbers break as soon as a step is added or removed. Name the step in words, or move it into a function whose name
says what it does.

Check: `node {assets}/checks/numbered-steps.mjs {scope}`

## A source file never carries a copyright or license notice such as a `Copyright` line or `SPDX-License-Identifier`.

Pack.

The license of the project lives in its `LICENSE` file. A per-file notice repeats it, and drifts when the license or the
year changes.

Check: `node {assets}/checks/license-notices.mjs {scope}`

## A doc comment is prose and has no `@param`, `@returns` or `@throws` tag and no empty body.

Pack.

Tags repeat what the signature already declares and go stale on every rename. Write prose that says what the function
does and why.

Check: `node {assets}/checks/doc-comment-tags.mjs {scope}`

## Every comment is one or more sentences that start with a capital letter.

Pack.

A sentence with a capital is easy to scan and reads as a statement of fact. One form for every comment keeps review
about content.

Check: `node {assets}/checks/comment-sentences.mjs {scope}`

## Committed code never contains commented-out code, such as a disabled statement or an earlier implementation.

Pack.

Commented-out code is never run, never tested and never updated, so it is wrong by the time someone revives it. Delete
it; version control keeps it.

## Every exported function and class has a doc comment that starts with a description.

Pack.

An exported function or class is used by people who did not write it. A doc comment that starts with what it does saves
them from reading the body.

Check: `node {assets}/checks/export-doc-comments.mjs {scope}`
