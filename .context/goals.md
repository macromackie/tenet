---
type: strategy
title: Goals
description: What a good review changes for the owner, the author and the next person to edit the code.
---

# Goals

**An agent should want to run Tenet on every diff.** The first priority is to
help the author finish without slowing them down. A fast command that sends
the author on a needless detour still costs time. We accept that some bugs
will get through. Chasing perfect coverage at the expense of everyday use
defeats the purpose.

## Convergence

**A good repair should end the review.** Design for real work in progress.
Aim for one run on a clean diff and two when the author needs to fix something.
A third should be unusual. These are goals. A proven breach stays open for
as long as it takes to settle it.

- **First review.** Give the author the evidence to fix related issues together.
  Name the smallest check that would expose an incomplete repair and the
  behavior to preserve. Let the author choose the implementation.
- **After the fix.** Recheck the original promise on the current diff. Accept
  a different solution that satisfies it. Keep corrections and exceptions
  while their premises hold. Never turn a suggestion into a new requirement.
- **Another round.** Explain what still fails, what the edit broke, which
  premise changed or what the last review missed. If a different design merely
  seems nicer now, the author has no more work to do on that point.

[Measure the whole session](evaluation.md#measure-convergence), including
replies and retries. Investigate every fourth run. Measure reviews of
existing code (`tenet --all`) separately.

**Judge the whole change.** Tenet earns its time when it prevents a mistake
the author would ship, saves them work or makes the next change easier.
A correct finding can still cost more than it saves. Count the time spent
understanding it, checking the claim and recovering from a bad suggestion.
If authors routinely have to defend sound work, fix that before adding coverage.

## What matters most

1. **Protect the author's time.** Compare the same work with and without Tenet.
   Count waiting, reading, testing, edits and replies. Check the slowest sessions
   and the ordinary clean diff. A false alarm can cost both time and working code.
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
