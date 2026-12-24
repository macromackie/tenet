---
type: strategy
title: Goals
description: What a good review changes for the owner, the author and the next person to edit the code.
---

# Goals

Tenet earns its place when an agent catches a mistake it would have shipped, fixes it
without losing working behavior and leaves the next change easier to make. On a good
change, the best review is often a quick, quiet pass.

Compare the same task with and without a review. If both versions work, ask how
long each took and what the next author had to do. Saving an hour of investigation
can make a review worthwhile even when the author could have found the bug alone.

## Choose the design you want to keep

Start with the jobs the software must do today. Trace the common operations from the
caller to the result. Which facts must survive? Which decisions should have one owner?
Which parts need to change independently?

Compare plausible designs against those same needs. Try two ordinary changes in
each design. Change the common rule, then grant one caller an exception. Existing
data, permissions and promises to callers matter. A familiar layout or a small
diff carries less weight.
Prefer the simplest complete design, even when getting there takes a larger edit.

Suppose a queue retries failed deliveries and each new sender adds its own retry loop.
Copying a neighboring sender looks consistent. It also multiplies the number of attempts.

- **A better destination.** The queue decides when to retry a queued delivery. Each sender
  makes one attempt and reports failure. A change to the retry limit has one home.
- **A safe step.** Move one sender and its queue policy together. Keep the other senders
  working, direct new ones to the queue and name when the old helper can go.
- **A reason to keep things separate.** An interactive password reset may need to fail
  immediately so the user can try again. A background receipt can wait. Sharing a mail
  transport does not mean the two operations should share a retry policy.

The [reshape skill](../skills/reshape/SKILL.md) helps the author choose a destination.
A contract can record the decision. Tenet can then tell whether a change moves toward it
without demanding that the author finish the whole migration today.

## Who decides

- **The owner** decides what must hold and resolves consequential choices the code cannot settle.
- **The author** writes the code and the contracts, tests the result and explains exceptions.
- **Tenet** checks the change against the contracts. It shows the evidence and what would settle
  each issue. The author remains responsible for the fix and the decision to land.

## What matters most

1. **Tell the truth about the review.** Say which work was checked, which questions remain
   and which exceptions were accepted. An incomplete review cannot pass.
2. **Improve the outcome.** Catch consequential mistakes. Preserve working features, data and
   good migrations. A noisy review that sends the author in the wrong direction can do harm.
3. **Reduce the time to a correct result.** Count waiting, reading, fixing, explaining and
   checking again. A few extra seconds can be worthwhile if they prevent a bad edit.

A reviewer will miss some problems. Investigate a missed permission check even if the
overall score went up. Accept that a quick review may leave a subtle design question
open when the contract and evidence support more than one answer. Speculation costs
the author time on every change.

Keep the ordinary workflow short enough to remember.
The author runs `tenet`, fixes the cause or explains an exception, then checks the result.
Tests, linters and the repository's merge process keep their own jobs.

[Evaluation](evaluation.md) describes how to compare outcomes. [Evidence](evidence.md)
records what we know so far.
