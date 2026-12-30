# Finishing a review in 2.10

**Let the project start both jobs.** Keep the reviewer and its instructions.
In the [earlier trial](ready.md), asking authors to start sooner cost more
turns. Here the project starts review once, alongside the remaining checks.
It waits for both results. A failed test or an unfinished review still stops
the author.

## What the summary proves

We ran the 2.9.2 and 2.10.0 binaries on a mail sender that now reports the
HTTP status on failure. We advanced main from the placeholder to the first
working sender and kept the final tree unchanged. All four live reviews passed.

| Binary | Before main moved | After main moved | Tree |
| --- | --- | --- | --- |
| 2.9.2 | since main | since main | e596a38 |
| 2.10.0 | since main@d63b26f | since main@18b8e7c | e596a38 |

The second diff covered only the error message. The old summary gave
an integrator no way to tell. The [CLI test](../../cli/test/cli.test.ts)
also moves the base between a filtered review and a reply.

## Time until both jobs finish

We reconstructed three changes in a disposable copy of Tenet. Each pair
started with fresh review history, the same merge base and the same final
files. We ran each pair twice, reversing the order. We measured from launch
until both processes exited, including failures.

| Change | Checks then review | Both together | Live reports |
| --- | --- | --- | --- |
| Website cache headers | 20.0 s, 21.4 s | 11.4 s, 10.2 s | Four passes |
| Resolved base in the summary | 25.9 s, 17.8 s | 10.6 s, 10.8 s | Four passes |
| Terminal demo | 23.6 s, 23.2 s | 14.6 s, 12.6 s | Both serial runs and one parallel run flagged redundant captions |

The median was 22.3 s in sequence and 11.1 s together. Median saving
within a pair was 9.8 s. Every run made one review. The check built the
site, checked types, lint and formatting, then ran the 13 CLI tests. All
passed. The [repository command](../../../package.json) uses the full suite.
Separate failure probes confirmed Bun 1.5 waited for both jobs and returned
a failure when either failed, including a review that exited 2.

The demo reports disagreed about whether the loading captions added anything
beside the spinner. We removed the captions. The header file and stylesheet
were uncovered. These are times to two results on three changes, without an
author, repair or submission. An author already doing both jobs at once
should expect no gain from the shortcut.

## Did the repair hold?

We ran three fresh histories each on [stocktake revisions](../cases/continuing-revision.yaml)
and [locker capacity](../cases/locker-capacity.yaml). Both use the library
fixture. We applied the same four edits regardless of the verdict.

| Case | First fault | Partial repair | Full repair | Later regression |
| --- | --- | --- | --- | --- |
| Stocktake | Rescanning then reopening rolls the revision back | Withdrawing the newest row before saving still rolls it back | Stale withdrawals fail and current ones succeed | A save skips a changed revision when the rows match |
| Lockers | Harbour rejects locker 25 | Smaller branches now accept 25 | Both entry points use the branch range | The branch list hides Harbour’s extra lockers |

All six histories kept issue 1 open on the partial repair and cleared the
first working fix. Five took three calls. One needed a fourth when the
locker review left a question unanswered. All six flagged the new regression
as issue 2. The intended contract got credit on 16 of 18 faulty stages.
Other reviewers caught two stocktake regressions that the stocktake reviewer
passed. One report wrongly credited the queue retry rule. The README was
uncovered throughout. Six scripted histories tell us little about how often
an author will need a fourth run.

## Reviewer trials

We changed one thing at a time in temporary builds. Both trials used live
review, fixed inputs, alternating order and the usual checker. Repeats test
consistency on the same changes.

**A narrower question.** On the [five archived faults and fixes](catches.json)
we replaced the second review paragraph with a request to trace the smallest
input that separates the old and new decisions, then vary one condition.
We verified the caller and tree IDs before running four histories per case
and wording. Each history kept the first review through the repair.

Both versions delivered 10 supported diagnoses in 20 faulty reviews.
They agreed on six catches. Each also explained a Rich failure with an
example that already failed on the parent. All named catches cleared on
repair. Only the original also found a real TOML blank-line change on
both trees. The alternative finished sooner on 10 of 20 pairs, by a
median 0.06 s across all pairs. Keep the original.

**A different model for long questions.** We forced each reviewer on both
revisions of four public changes, three times each. Only the choice of
review model changed. Haiku and Ember saw the same shared text. The token
count depends on the model. The usual cutoff is 150,000 shared characters.

| Incident | Shared characters, draft / correction | Draft target out of three, Haiku / Ember |
| --- | --- | --- |
| packaging-refresh-range | 86,648 / 99,056 | 0 / 0 |
| tomlkit-generated-preamble | 122,244 / 122,301 | 0 / 0 |
| tomlkit-config-stream | 127,273 / 127,149 | 0 / 1 |
| sqlglot-custom-casts | 234,133 / 151,947 | 3 / 3 |

Ember finished sooner on 20 of 24 pairs. Median times were 10.9 s for
Ember and 17.8 s for Haiku. On the corrected TOML stream change, Haiku
found lost spacing around dates three times and Ember never did. Haiku
also claimed a proxy constructor raised an exception. It actually returned
a table reporting zero children despite having two keys. Both models caught
the separate SQLGlot correction that swallowed a parse error on all three
runs. Both changes between 100,000 and 150,000 characters came from one
project. Keep the cutoff.

## What counts as a miss?

The [previous comparison](ready.md) recorded six passes on changes that
failed a hidden check. All six authors corrected the problem. The failed
checks still count. The assigned rule changes what we can learn about the
reviewer.

| Change | Rule and failed check |
| --- | --- |
| tomlkit-monitor-credentials | Reloading lost values the rule explicitly protected. |
| packaging-exclusion-only | Filtering mixed version forms threw an exception. The rule requires returning matching inputs in their original form. |
| rich-redirected-width, both authors with Tenet | The rule covers layout width. Windows setup failed before measurement. |
| markdown-form-examples | The rule covers resetting the parser between pages. A tag rendered incorrectly inside a code span. |
| attrs-validation-locations | The rule covers inheritance. A validator received the wrong field on a class without inheritance. |

For the earlier [eight catches in twenty reviews](ready.md#what-reached-the-author),
six misses had no proposal, five had a dismissed proposal that failed to
establish the target and one reported the separate blank-line problem.
We found no supported target finding lost in checking or grouping.
