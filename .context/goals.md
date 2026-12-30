---
type: strategy
title: Goals
description: What a good review changes for the owner, the author and the next person to edit the code.
---

# Goals

**An agent should want to run Tenet on every diff.** Help the author
finish sooner while keeping the work at least as good. An agent can
already solve many tasks unaided. Saving time on those tasks counts.
Chasing every possible bug at the expense of everyday use defeats the purpose.

**Aim to beat unaided Sol High consistently.** For the [next release](evaluation.md#decide-what-to-keep),
ask whether agents can finish sooner than with today’s Tenet and still
depend on the review. That gain is worth shipping even if the unaided
agent still finishes first.

**Save the author a job.** A rule title can tell the author what to test
as they find the caller. Reviewers check the rules while the author runs
remaining tests. Skip a second manual sweep of the same rules.

On a [real diff](evaluation.md#compare-the-same-draft), ask what changed
for the caller. Did the author avoid a correction? Did a working diff
get through untouched? If review took longer, show which failure it
prevented or which later change it made easier. Keep the time visible
even when the extra work paid off.

## Convergence

**A good repair should end the review.** Aim for one run on a clean
diff and two when a fix is needed. A third should be unusual. A proven
breach stays open until settled, however many runs it takes.

- **First review.** Give the author enough evidence to fix related issues together.
  Pair the smallest input that exposes a partial fix with the result the caller
  needs. Add another case only if it rules out a different mistake. Protect the
  nearest working case. Let the author choose the implementation.
- **After the fix.** Recheck the original promise on the current diff. Accept
  a different solution that satisfies it. Keep corrections and exceptions
  while their premises hold. Never turn a suggestion into a new requirement.
- **Another round.** Explain what still fails, what the edit broke, which
  premise changed or what the last review missed. A new preference or
  comparison base alone cannot overturn a decision.

[Measure the whole session](evaluation.md#measure-convergence). Did review
start in time to help? Did the first sound repair pass? What did the author
still have to do after a pass? Investigate every fourth run. Measure reviews
of existing code (`tenet --all`) separately.

**Count the work after integration.** A change with several contributors
needs one owner of the combined review. Count elapsed time until both
review and independent checks finish. If a test catches something after
a pass, credit the test. Keep the time spent investigating it visible.

## What matters most

1. **Protect the author's time.** Count waiting, reading, testing, edits
   and replies. Check the slowest sessions and the ordinary clean diff.
   Even a correct finding can cost more than it saves. If authors
   routinely have to defend sound work, fix that first.
2. **Keep it easy to use.** Give the author one short path from evidence to a
   decision. Prefer removing a question, setting or step. Put hard cases in
   the evals before adding anything to the review.
3. **Catch mistakes the author would ship.** Show the caller's wrong result
   or the precise breach of a written design rule. Preserve working behavior,
   data and sound migrations. Test whether the next change gets easier.

These priorities guide what we build. Every review still has to tell the truth.
Report proven violations of the owner's rules. Investigate a missed permission
check even when the overall score goes up. Say what was checked, what remains
open and which exceptions were accepted. A review needs live OpenRouter access.
An incomplete review cannot pass.

## Choose the design you want to keep

Choose the simplest design that meets today's needs before planning the migration.
Preserve existing data, permissions and promises to callers. A larger edit can
be worth it if it leaves fewer places to understand and change.

Compare designs by trying two ordinary requests on each. First change a shared
rule. Then give one caller an exception. Can you change the rule once and still
keep the exception local?

Suppose a queue retries failed deliveries and each new sender adds its own retry loop.
Copying a neighboring sender looks consistent. It also multiplies the number of attempts.

- **Destination.** The queue decides when to retry a queued delivery. Each sender
  makes one attempt and reports failure. A change to the retry limit has one home.
- **A safe step.** Move one sender and its queue policy together. Keep the other senders
  working, direct new ones to the queue and name when the old helper can go.
- **A deliberate difference.** An interactive password reset may need to fail
  immediately so the user can try again. A queued receipt can wait. The two can
  share a mail transport and keep separate retry policies.

The [reshape skill](../skills/reshape/SKILL.md) helps the author choose a destination.
A contract can record the decision. Tenet can then tell whether a change moves toward it
without demanding that the author finish the whole migration today.

## Who decides

- **The owner** chooses the rules, identifies which specifications or examples define required
  behavior and resolves consequential choices the code cannot settle.
- **The author** writes the code and the contracts, checks the request independently and explains exceptions.
- **Tenet** checks the change against the contracts. It shows the evidence and what would settle
  each issue. The author remains responsible for the fix and the decision to land.

See [how to finish a change](flows.md#finish-a-change) and [how to compare outcomes](evaluation.md).
