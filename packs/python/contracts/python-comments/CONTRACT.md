---
name: python-comments
description: Python comments and docstrings state reasons, follow one form and cover every public name.
governs:
  - "**/*.py"
---

# Comments

A comment is read only when it tells the reader something the code cannot. These clauses keep comments and docstrings
to reasons, in one plain form, and keep tool output and history out of the source.

## A comment never names a repository contract, by number, name or path, or a review tool as the reason for behavior.

Pack.

"Required by contract 12" sends the reader elsewhere and goes stale when the contract moves. State the reason itself.
The check knows the contract names under `.contracts/`. A comment about a program the code runs, which happens to be a
review tool, gives no reason and passes.

Check: `node {assets}/checks/contract-reference.mjs {scope}`

## A comment or docstring states a reason, constraint, invariant or consequence that the code and its names cannot show, and never restates the code.

Pack.

`# increment the counter` above `count += 1` costs a line and says nothing. Say why the count matters, or delete the
comment.

## A comment never narrates change history, such as what the code used to do or when it changed.

Pack.

History belongs to version control, where it stays true. A comment such as `# used to retry here` is wrong the moment
someone reads it without the old code.

## A comment never describes a value's shape that a type annotation or model can declare.

Pack.

`# dict of user id to list of roles` is a type the checker cannot see. Write `dict[UserId, list[Role]]`, or a model, and
the tool keeps it true.

## No comment contains a task marker such as `TODO`, `FIXME`, `XXX` or `HACK`.

Pack.

A marker in the source is a task nobody owns and nobody is reminded of. Track the work in the issue tracker and leave
the code as it should be read today. Docstrings count as comments here.

Check: `node {assets}/checks/task-marker.mjs {scope}`

## A comment never numbers or letters a step, such as `# 4.` or `# (g)`.

Pack.

Numbered steps must be renumbered whenever one is added, and the numbers usually echo a plan the reader never saw. A
named function per step says the same thing and stays true.

Check: `node {assets}/checks/step-number.mjs {scope}`

## A source file never carries a copyright or license notice such as a `Copyright` line or `SPDX-License-Identifier`.

Pack.

The repository's license file covers every file in it. A notice per file is noise that drifts from the real terms.

Check: `node {assets}/checks/license-notice.mjs {scope}`

## A docstring is prose and has no `Args:`, `Returns:`, `Raises:` or `Yields:` section and no empty body.

Pack.

Parameter sections repeat the signature and its annotations, and go stale first. Say in sentences what the function does
and what a caller must know.

Check: `node {assets}/checks/docstring-sections.mjs {scope}`

## Every comment is one or more sentences that start with a capital letter.

Pack.

Sentences are the form a reader parses fastest, and one form makes every comment look like it belongs. Tool directives
such as `# noqa: E501` or `# jscpd:ignore-start`, a link and a leading backtick are exempt.

Check: `node {assets}/checks/comment-sentences.mjs {scope}`

## Committed code never contains commented-out code, such as a disabled statement or an earlier implementation.

Pack.

Code in a comment is neither run nor tested, and nobody knows whether it still works or why it was kept. Version control
keeps the old version.

## A module opens with a docstring that summarizes it, and an executable script also says how to run it.

Pack.

The first lines of a file are what a reader sees in an editor and in `help()`. A script's docstring is its usage line,
so a reader can run it without reading the code.

## Every public module, class, function, method and `__init__` has a docstring.

Pack.

A public name is used by people who did not write it. A name is public when it does not start with `_`, and, when the
module has `__all__`, when `__all__` lists it.

Check: `node {assets}/checks/missing-docstring.mjs {scope}`
