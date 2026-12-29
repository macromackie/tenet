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

[Compare the whole workflow](evaluation.md). Start two authors on the
same request and original code. One works without Tenet. The other
uses the contracts, agent skill and live reviews. Try the next request
on each result. If a rule keeps retries in the queue today, tomorrow's
change to the retry limit may take just one edit.

**Save the author a job.** Reviewers check the contracts while the author
tests the change. A second manual sweep of those rules defeats the purpose.
If review costs time, show which bug it prevented or which later edit it
made easier. A fast answer is useful only if it meets the same requirements.

Count a catch when it changes the result. Can the caller do something
that failed without Tenet? Did the author avoid another round of work?
Measure time through that correction. A longer list of findings earns
no credit on its own.

## Convergence

**A good repair should end the review.** Design for real work in progress.
Aim for one run on a clean diff and two when the author needs to fix something.
A third should be unusual. These are goals. A proven breach stays open for
as long as it takes to settle it.

- **First review.** Give the author enough evidence to fix related issues together.
  Pair the smallest input that exposes a partial fix with the result the caller
  needs. Add another case only if it rules out a different mistake. Protect the
  nearest working case. Let the author choose the implementation.
- **After the fix.** Recheck the original promise on the current diff. Accept
  a different solution that satisfies it. Keep corrections and exceptions
  while their premises hold. Never turn a suggestion into a new requirement.
- **Another round.** Explain what still fails, what the edit broke, which
  premise changed or what the last review missed. If a different design merely
  seems nicer now, the author has no more work to do on that point. A new
  comparison base alone cannot overturn a decision.

[Measure the whole session](evaluation.md#measure-convergence). Did review
start in time to help? Did the first sound repair pass? What did the author
still have to do after a pass? Investigate every fourth run. Measure reviews
of existing code (`tenet --all`) separately.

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
