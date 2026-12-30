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

**Give each decision one home.** Git supplies snapshots and searches.
[Pi](https://github.com/earendil-works/pi) runs the agents. Code assigns work,
points to evidence, validates answers and tracks decisions. Reviewers and
checkers judge the change against the owner's contracts. The author tests
the result and chooses the repair.

**Make the rule title useful before review.** State one promise the author
can act on. “Leave caller-owned streams open” tells the author what to test
after writing a file. Put the closest exception in the body. A writer that
opened the file itself should close it. Give the author titles and a way to
open the files. Give reviewers the full contracts.

**Every instruction costs time.** Keep the review procedure in the
[review skill](../skills/tenet/SKILL.md). Give each command one job and
each failure a next step. Put repository-specific checks in `AGENTS.md`.
Keep the common path short enough to use on every change. Measure what
agents actually read and repeat, including after a pass. If an author
has reproduced a failure, help them try a repair while the relevant
code is still in view. Keep the review and the caller’s tests intact.

**One agent owns the final review.** Parallelize independent checks.
A code path that works alone can still break a caller after integration.
Check the assembled change and [share the evidence](flows.md#when-several-agents-contribute).
Skip a second sweep of rules that already passed on the same diff.

**Fix a miss at its source.** Reproduce the problem. Read the rule and the
[trace](design.md#watching-a-run). Was the rule unclear? Did a reviewer miss a
caller, a checker drop a fact or the report lose a condition? Did the author
receive the evidence in time to act on it?

- Use a type, test or linter for a decision it can make reliably.
- For a mistaken judgment, try a clearer contract. For wasted work,
  simplify the author's instructions. Replace wording before adding steps.
- **Keep the core stable.** Hold the commands, review steps, reviewer
  prompts, models and saved state fixed while testing those changes.
  An engine change needs a reproducible failure that clearer guidance
  cannot solve.

**Keep experiments in the [evaluation suite](../workspaces/evals/README.md).**
Try an unfamiliar failure and a correct alternative. Check the next change too.
Never cut review scope or caller checks to save time. A faster verdict
can still cost the author another edit. [Compare time to verified work](evaluation.md#measure-time)
and report quality and spend separately. If the benefit is unclear,
keep the simpler design.

## What deserves a finding?

**Show how the diff breaks the owner's rule.** Point to the selected edit
that breaks a promise or leaves it only partly fulfilled. An unchanged route
can still bypass a new requirement. Evidence can come from any file.
Leave unrelated old defects for `tenet --all`.

**Where could the example pass while the caller still gets the wrong result?**
Follow the value to the code that uses it. A refund can zero the balance
and leave the purchase amount intact. If the receipt reads the balance,
it now says the customer paid nothing. Check the receipt for that order
before and after the refund.

**Prove each claim.** An independent checker should try to disprove it.
Before calling a difference a regression, show which promise still
requires the old result. A design rule can say who decides the balance
without specifying the amount. Keep its remedy within that rule.
Distinguish reading code from running a test. A search that found
no callers can miss a public export.

| Claim | Evidence |
| --- | --- |
| A caller gets the wrong result | Follow a possible input through guards and helpers to the code that uses the result. Compare the same case before and after. |
| The change breaks a written design rule | Name the rule and locate the decision. If the loans module owns fee policy, the queue can supply the dates. Choosing the fee in the queue breaks the rule even when every fee is correct. |
| A policy now has two implementations | Trace an input to each independent decision and the caller that uses it. Show which caller a fix in just one place would miss. A check that repeats an earlier guarantee decides nothing. |

**Show why callers must agree today.** A locker quote and the final charge
must use the same tariff. If each sets the price independently, changing
only the charge leaves a stale quote. If both call the same pricing function,
different field names are fine. A partner's warehouse can have its own
tariff even when the math is identical.

## What does the author need?

**Write like a teammate who found the bug.** The title names the fault.
Point to the line that explains it. Give the smallest input that still
fails, including the [arguments that trigger it](research/diagnostics.md#keep-the-argument-that-makes-it-fail).
Show what the caller gets in the units the code uses. Skip praise, severity
labels and internal reviewer discussion. In “Done when”, give the result that
would prove the fix. Use a second sentence for a distinct check. See the
[timeout example](research/diagnostics.md).

**Make the next check obvious.** Ask what would still fail after the most
obvious partial fix. Lead with a small example the author can try. Point
to the decision and the next caller that uses its result.
For a shared operation, identify the other site and which differences
to preserve. Let the author choose the implementation.
[Staged migrations](goals.md#choose-the-design-you-want-to-keep) can move one
caller at a time.

**Try interrupting the recovery.** A command interrupted while running
prints a newline and exits with status 1. Interrupt the newline itself.
Does the caller still get 1? A requested exit of 12 should still give 12.
“Handle interruptions” alone lets the author fix the first path and
break the second.

**Try the next call with existing state.** Suppose guests may see only events
since joining. An editor downloads the full history, then becomes a guest.
A fresh export may respect the cutoff while a cached download still returns
everything. Check both routes as a guest and again when the editor role returns.

**Keep the result when combining findings.** Group findings one fix settles.
Each finding belongs to at most one group. If rules demand incompatible
results for the same input, state what they agree on and ask the owner
to choose between the outcomes. Two proposed fixes for one result can both work.

Keep each distinct outcome in “Done when”. Suppose the owner says an
empty label hides the name. “Stop at the first matching label” still
leaves room to display the wrong name. Give
[an example the author can try](research/repair.md#compare-the-advice).

> An empty label hides the name in that market. The lookup finds the
> empty string, but the page replaces it with the original name.
>
> **Done when** both the page and the product list show a blank name for
> `{"fr-CA": "", "fr": "Thé"}` in `fr-CA`. Remove the `fr-CA` key and both
> show “Thé”. The item stays available in both cases.

**A correction must reach the author.** Show the latest decision for each
open finding. If a reply disproves part of it, check what remains against
the original example. Drop unsupported claims from the title, evidence,
explanation and “Done when” together.

Before asking the author to undo a fix, point to the requirement that
rules out the current result. The previous implementation shows what
used to happen. The owner may have asked to change it.

The [Rich review](../workspaces/evals/studies/2.8.md#what-got-in-the-way)
conceded that the default should stay and still told the author to
change it. A valid objection to a new option cannot justify that demand.

**Leave the implementation open** unless the rule specifies it. Before
asking to delete an unused option, check whether an existing caller should
use it. An exit helper can take an optional message. If the only callers
print errors, trace the successful exit too. It may need the same protection
without a message. Removing the option alone leaves that failure in place.

For the [loan lists](../workspaces/evals/cases/loans-that-have-ended.yaml),
hard-coding 200 would remove an unused option but still hide loan 201.

> **Done when** the unused limit option is gone, all active loans appear in due
> date order even with 201 loans, and all ended loans appear latest first.

## What changes after an edit?

**Keep the expected result stable.** Close the finding as soon as a repair
meets the rule, however the author did it. To reverse a decision, show
the rule, request or code that disproves it. Rewriting a test to expect
a fallback name doesn't settle whether the owner wanted a blank label.

**Check the original promise first.** Trace the example and each named
caller through the repair. For a new caller, read its guards. An input
it rejects before delegation cannot prove the old problem persists.
If the patch singles out one case, try another that should work for the
same reason. A parser that handles a semicolon can still
[break on a comma](research/next-case.md). Keep the original working
case too. For a design repair, follow each caller to the decision.
Check the full selected diff. Give the earlier finding number and
current evidence together for any continuing breach.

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
