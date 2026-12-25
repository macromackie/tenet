---
type: strategy
title: Goals
description: What a good review changes for the owner, the author and the next person to edit the code.
---

# Goals

**Help the author catch a mistake they would otherwise ship.** If the author would
have fixed it anyway, did the review save work? Compare what the author submits
and how the next change goes with and without Tenet.

A clean change should pass the first time. For a typical diff that needs work,
aim for one thorough review, one batch of fixes and one short verification.
The first report should show what fails and what must still work. The next
review should check the repair, including its effects on other callers.

Aim to [finish correctly within three runs](evaluation.md#decide-what-to-keep).
There is no cutoff. A missed failure or a regression introduced by the repair still
matters on the fourth run. Find out why it took that long to catch.

## What matters most

When goals compete, use this order.

1. **Tell the truth about the review.** Say what was checked, what remains open and
   which exceptions were accepted. An incomplete review cannot pass. If OpenRouter
   is unavailable, explain what the author needs to restore before trying again.
2. **Improve the result.** Catch mistakes the author might ship. Protect working
   behavior, data and sound migrations. Make the next ordinary change easier.
   Report a real regression even if it costs another round.
3. **Shorten the time to a correct change.** Count waiting, reading, fixing, explaining
   and testing. A longer first review can pay for itself by preventing a bad repair.

Investigate a missed permission check even when the overall score goes up.

## Choose the design you want to keep

Start with the jobs the software must do today. Trace the common operations from the
caller to the result. Which facts must survive? Which decisions should have one owner?
Which parts need to change independently?

Compare plausible designs against those same needs. Try two ordinary changes in
each design. Change the common rule, then grant one caller an exception. Existing
data, permissions and promises to callers matter. Prefer the simplest complete
design, even when getting there takes a larger edit.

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

- **The owner** chooses the rules, identifies which specifications or examples define required
  behavior and resolves consequential choices the code cannot settle.
- **The author** writes the code and the contracts, checks the request independently and explains exceptions.
- **Tenet** checks the change against the contracts. It shows the evidence and what would settle
  each issue. The author remains responsible for the fix and the decision to land.

See [how to finish a change](flows.md#finish-a-change) and [how to compare outcomes](evaluation.md).
