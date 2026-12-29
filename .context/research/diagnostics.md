---
type: concept
title: What makes a finding easy to act on?
description: Show the failing input, the decision that caused it and the result that would settle the issue.
generated: { by: codex/gpt-6, at: "2026-12-29T03:25:22Z" }
sources:
  - id: rustc
    resource: https://rustc-dev-guide.rust-lang.org/diagnostics.html
  - id: ty
    resource: https://astral.sh/blog/ty
  - id: ruff
    resource: https://docs.astral.sh/ruff/rules/unused-import/
  - id: elm
    resource: https://github.com/elm/compiler/blob/main/hints/type-annotations.md
---

# What makes a finding easy to act on?

Give the author a case they can try. Suppose a client promises that a timeout
of zero disables the timer. “Ensure the client handles timeout values
consistently” leaves the author guessing which request fails.

    1. Requests with timeout set to 0 stop after 30 seconds
       client.ts:18
       > const seconds = options.timeout || 30

       The `||` fallback treats 0 as a missing value.

       Done when: Passing 0 disables the timer. Leaving the timeout
       out still gives the request 30 seconds.

The second check catches a fix that also disables the default timer.
Leave the choice of operator to the author.

## Keep the argument that makes it fail

One report on a [partial Humanize fix](../../workspaces/evals/partials/history.yaml)
said that suppressing hours still printed `2 hours and 15 minutes` for
8,100 seconds. The obvious test passed. The report had left out the
requested precision. We tried both calls on the same edit.

    precisedelta(8100, suppress=["hours"])
    # 135 minutes

    precisedelta(8100, suppress=["hours"], minimum_unit="minutes")
    # 2 hours and 15 minutes

Both should give `135 minutes`. Quote the complete call when a default
changes the answer. Run the example before counting a finding as useful.

## What to borrow

- [rustc](https://rustc-dev-guide.rust-lang.org/diagnostics.html#diagnostic-output-style-guide)
  keeps the message short and points to the smallest useful piece of code.
- [ty](https://astral.sh/blog/ty) shows the assignment alongside the declaration
  that explains the error. Include a second location when it answers “why?”
- [Ruff](https://docs.astral.sh/ruff/rules/unused-import/#fix-safety) checks
  whether removing an import changes the public interface. Look for the
  caller a quick fix would break.
- [Elm](https://github.com/elm/compiler/blob/main/hints/type-annotations.md)
  can identify a mismatch without knowing which side the author meant to change.
  Let the contract decide what the repair must preserve.

## Check the wording

Can the author trace the input through the actual guards? Which rule requires
the expected result? Would “Done when” reject a partial fix and accept a
different correct one? Keep every independent failure when shortening a report.
Then [compare the repairs](repair.md) and the time to finish.
