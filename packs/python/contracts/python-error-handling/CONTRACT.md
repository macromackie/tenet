---
name: python-error-handling
description: Python exceptions propagate unless a handler re-raises, translates, retries or records a failed unit.
governs:
  - "**/*.py"
---

# Error handling

An exception that nobody sees costs more than the crash it replaced. These clauses let exceptions propagate unless a
handler does something real with them, and release every resource on the way out.

## Code that holds an external resource releases it in a `finally` block or context manager that runs when the caller fails.

Pack.

A file, connection or lock released only on the success path leaks on the first exception, and a leaked lock stops every
later caller. Open it with `with`, or release it in `finally`.

## An `except` block never holds only `pass`, and code never calls `contextlib.suppress`.

Pack.

An `except` that passes turns a failure into wrong data that surfaces far away, and `suppress` is the same thing in one
line. A body of only `...` counts as `pass`; a comment beside it does not change that.

Check: `node {assets}/checks/silent-except.mjs {scope}`

## An `except` block re-raises, raises another error `from` the cause, retries, records a failed unit of work, or sets an exit status.

Pack.

These are the things a handler can do with a failure that keep it visible. Logging and carrying on, or returning a
default, is none of them: the caller cannot tell the work failed.
