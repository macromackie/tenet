---
type: strategy
title: Principles
description: How to keep Tenet simple, decide when to interrupt an author and recognize a complete repair.
---

# Principles

## What belongs in Tenet?

**Keep the everyday decision simple.** An author runs `tenet` on the diff,
reads the evidence and either fixes the problem or explains an exception.
A better review should ask less of the author.

**Give each job one owner.** Git supplies snapshots and searches.
[Pi](https://github.com/earendil-works/pi) runs the agents. Code selects work,
validates answers and tracks decisions. Reviewers and checkers judge the change
against the owner's contracts. The author runs tests and chooses the repair.

**Fix a miss at its source.** Reproduce the problem. Read the rule and the
[trace](design.md#watching-a-run). Was the rule unclear? Did a reviewer miss a
caller, a checker drop a fact or the report lose a condition? Did the author
receive the evidence in time to act on it?

- Use a type, test or linter for a decision it can make reliably.
- For a mistaken judgment, try a clearer contract first. Then check the
  evidence, the question and the model. Replace unclear wording before
  adding instructions.
- **Keep the core stable.** Start with what the author or reviewer read.
  Prefer a clearer rule, prompt or step in the agent's instructions.
  Before adding a command, model call or saved state, name the demonstrated
  failure that better guidance cannot solve. Retire the path it replaces.

**Keep experiments in the [evaluation suite](../workspaces/evals/README.md).**
Try an unfamiliar failure and a correct alternative. Check the next change too.
If the only gain is speed, say how much time the author saved. If the benefit
is unclear, keep the simpler design.

## What deserves a finding?

**Show how the diff breaks the owner's rule.** Point to the selected edit
that breaks a promise or leaves it only partly fulfilled. An unchanged route
can still bypass a new requirement. Evidence can come from any file.
Leave unrelated old defects for `tenet --all`.

**Prove each claim.** An independent checker should try to disprove it.
Start with the owner's words. Which result did they ask to change? Which
nearby case should still work? A difference from the old code can be the
point of the change. A search that found no callers can miss a public export.

| Claim | Evidence |
| --- | --- |
| A caller gets the wrong result | Follow a possible input through guards and helpers to the code that uses the result. Compare the same case before and after. |
| The change breaks a written design rule | Identify the rule and where the work happens. If loans must own fee policy, moving the calculation into the queue breaks that rule even when every fee is correct. |
| A policy now has two implementations | Give a reachable input where each site decides the outcome. A check that repeats an earlier guarantee may be redundant without deciding anything. Show which caller a fix to one site would miss. |

**Show why the decisions must agree today.** A quote for our locker and
the final charge for that locker must follow the same tariff. If each computes
the price independently, changing only the charge leaves a customer with a
stale quote. A partner's warehouse can have its own tariff even when the math
is identical. Leave it alone. A written design rule can still require a
particular owner for the calculation even when every price is right.

## What does the author need?

**Make the next check obvious.** Ask what would still fail after the most
obvious partial fix. Lead with a small example the author can try. Point
to the decision and the next caller that uses its result.
For a shared operation, identify the other site and which differences
to preserve. Let the author choose the implementation.
[Staged migrations](goals.md#choose-the-design-you-want-to-keep) can move one
caller at a time.

**Try the next call with existing state.** Suppose guests may see only events
since joining. An editor downloads the full history, then becomes a guest.
A fresh export may respect the cutoff while a cached download still returns
everything. Check both routes as a guest and again when the editor role returns.

For example, a validator misses a negative quantity in a batch.

> Loading writes `Qty` at `.count`. Validation looks for `count` at the root,
> so `-1` gets through. Trace both paths to the same field. Check that row 1
> reports an error for `Qty` and keeps the valid field beside it.

The example gives the author a way to check their own fix. Requiring a
particular helper would make them defend other valid solutions.

**Keep the evidence when combining findings.** Show the line and
[an example the author can try](research/repair.md#compare-the-advice).
For behavior, give the input, what the caller gets and what they should get.
Distinguish reading code from running a test. Drop unsupported claims from
the title, evidence, explanation and completion condition together.
Combine findings one fix settles. Keep independent defects separate.

**A correction must reach the author.** If a reply disproves part of
a finding, check the remaining request against the original example.
The [Rich review](../workspaces/evals/README.md#what-got-in-the-way)
conceded that the default should stay and still told the author to
change it. A valid objection to a new option cannot justify that demand.

“Done when” states the required outcome. Leave the implementation open unless
the rule specifies it. For the [loan lists](../workspaces/evals/cases/loans-that-have-ended.yaml),
hard-coding 200 would remove an unused option but still hide loan 201.

> **Done when** the unused limit option is gone, all active loans appear in due
> date order even with 201 loans, and all ended loans appear latest first.

## What changes after an edit?

**Keep the finish line stable.** “Done when” describes the owner's rule.
If the reviewer got it wrong, correct it. Otherwise close the finding as
soon as the repair meets it. Never require the author's fix to resemble
the reviewer's suggestion.

**Check the original promise.** Trace the example and each named caller
through the repair. If the patch singles out one case, try another that
should work for the same reason. A parser that handles a semicolon can
still [break on a comma](research/next-case.md). Keep the original
working case too. For a design repair, locate the
decision and follow each caller to it. Check the full selected diff.
Link any continuing breach to its earlier finding and refresh the evidence.

**Explain a late finding.** Show what the repair broke, which premise changed
or what the previous review missed. A checker can supply missing proof. When
the previous tree is unavailable, say what the current code proves. File names
alone cannot date an edit. A change of preference cannot justify another round.

**Keep exceptions within their scope.** Suppose the owner allowed retries
only while an interactive command was the sole caller. A comment edit leaves
that reason intact. A new queued caller invalidates it. Reopen the original
operation under its number and report a separate breach in the new caller
as its own finding.

**Keep the limits visible.** Explain closures and accepted exceptions. Flag
facts the checker could not verify. Narrowing a review cannot settle a finding.
A pass needs at least one contract and no open issues or unanswered questions
in scope. Report gaps in coverage and interruptions.
