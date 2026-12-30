---
type: benchmark
title: Evidence
description: What Tenet caught, what it cost the author and how to check the result.
generated: { by: codex/gpt-6, at: "2026-12-30T08:27:00Z" }
sources:
  - id: judges
    resource: https://arxiv.org/abs/2608.12645
  - id: replies
    resource: https://arxiv.org/abs/2509.16533
---

# Evidence

## What changed for 2.10?

[Run live review alongside the final checks](../workspaces/evals/studies/verification.md).
In six pairs on three changes, the two jobs finished in a median 11.1 seconds
together and 22.3 seconds in sequence. One website finding varied. This
measures the last step for someone who runs the jobs in sequence. An agent
already running both at once has the same opportunity to save time.

The summary now identifies the actual merge base. The same tree on the same
branch can represent two different diffs. The prompt trial tied on supported
catches. Moving more work to Ember lost a reproducible catch. Keep both
the reviewer instructions and the model cutoff.

## Did the new instructions help?

**Skip the longer instructions.** In [60 starts on 30 PRs](../workspaces/evals/studies/ready.md)
the proposed opening verified 57 changes in a median 25.5 s. The 2.9.2
opening verified 58 in 24.6 s and unaided Sol High verified 58 in 19.7 s.
The proposal added 71 author turns. Neither assisted group wrote a new
test during review. On working changes the proposal left 5.2 s of
median waiting. Both groups cleared 28 of 30 first working repairs.

We kept the [2.9.2 opening](../workspaces/evals/studies/ready.md#which-opening-did-we-keep).
On 20 familiar diffs both it and the earlier branch wording verified
every submission. Only the 2.9.2 author caught a lost digit on a
shipping label. Neither review caught it.

**Start together when the diff is ready.** In a [timing experiment](../workspaces/evals/studies/ready.md#how-much-time-could-an-earlier-start-save)
starting review while Sol wrote a test saved a median 3.6 s across
nine pairs where every test and review passed. In full sessions, even
an explicit request to do this worked once in 26 starts. Measure when
the author actually launches review and what they do next.

**Repeat slow approvals on fixed code.** On one TOMLKit correction
the same reviewer read 43,425 tokens, 43,421 cached, in both runs.
It made no lookups. The provider reported 3,708 output tokens in one
run and 10,442 in the other. Both passed. Review took 20 s and 49 s.
Check how long the model spends answering before adding a search step.

**Keep testing the caller.** A reviewer caught two settings running
together when saving a TOML file. The assisted author fixed the file
and still missed submission. In Click, an author's own test caught
a default getting converted twice after review passed. Save inputs
like these as follow-ups. Count the finding, the working patch and
the verified submission separately.

Across [nine trials of three combined changes](../workspaces/evals/studies/ready.md#combined-changes)
every direct repair passed on run two. The longer sequence left four
reviews unfinished. On a separate replay of five earlier catches the
reviewer named the original issue only 8 times in 20 tries.

## What should we try next?

**Start with the author's first check.** In a [paired replay](../workspaces/evals/studies/focus.md#real-diffs)
on 14 upstream corrections, testing the caller while locating the code
cut assisted first-attempt turns from 63 to 46. Starting a ready review
with that check brought the count to 39. Tenet still took longer on 11
of 14 working changes. On six new faulty drafts, both agents verified
all six and Tenet took longer on two. Separate working and faulty changes
when deciding how to spend the author's time.

In the full 26-pair comparison, both agents verified all first submissions
and three of four follow-ups. Tenet took a median 3.1 s longer within
pairs. Even if the wait for review disappeared and everything else
stayed the same, nine of 14 working changes would still take longer.

**Separate slow edits from slow approvals.** On eight working changes
where both authors finished in two turns, waiting for review accounted
for 41.9 of the 48.8 extra seconds before grading. Look at the last
reviewer to finish. A bigger context window won't shorten that wait.

On the [repair follow-ups](../workspaces/evals/studies/focus.md#when-the-author-keeps-reading),
asking both authors to try a fix once a test reproduced the request
helped the assisted author finish eight of eight, up from six. Check
that the first edit preserves nearby behavior. Even with the new
instructions a repeat broke Humanize's rounding at 3,598 seconds.

**Keep ranking out of routine review.** [Jev](research/selection.md)
found an indirect promise in a loan reminder. On six real diffs even
handpicked passages gave no overall gain. Revisit selection when
showing a missing passage repeatedly changes the outcome.

## Does Tenet help finish a real PR?

On [60 previous handoffs](../workspaces/evals/studies/handoff.md), both
authors verified 59 on the first try. Both broke the same working
change. Assisted Sol recovered on correction by writing a better test.
The reviewer missed the error four times.

Tenet helped prevent dropped text in Rich and preserve TOMLKit headers.
Check the diagnosis as well as the patch. One review correctly identified
a missing method but claimed the parser crashed. The document parsed.
The caller saw a nonempty table report length zero.

### Earlier examples

In the [first twelve PR drafts](../workspaces/evals/studies/review.md),
Sol High with Tenet verified 12 repairs and Sol High alone verified 10.
Tenet took longer on eight of the ten shared successes. On both extra
repairs, the author fixed the problem before the first review. Look at
what the reviewer actually saw before crediting it with a repair.

In reverse order the assisted author verified 12/12 and the unaided
author 11/12. Both finished all twelve after one correction. Two
requests needed clarification. [Rerunning those cases](../workspaces/evals/studies/review.md#clarified-requests)
put both agents level on them. The remaining difference was Rich, where
the unaided first submission printed a ticket's hidden PIN in both runs.

On the [upstream corrections](../workspaces/evals/studies/review.md#what-the-checks-missed),
direct reviews found three problems the checks missed. Reproduce the
reported input before dismissing a finding on passing code. For nine
other corrections, both direct reviews passed.

One concrete benefit came from SQLGlot. All eight submissions passed
the benchmark. An extra check showed that the three assisted submissions
where Tenet flagged a swallowed parse error preserved the diagnostic.
The fourth assisted submission and all four unaided submissions lost it.
We chose this check after seeing the finding. Try a fresh caller before
generalizing from one PR.

## Does an agent finish sooner with Tenet?

**Tenet still costs time.** On the new PRs, 58 of 60 changes finished
within two reviews. Through correction, median time was 20.7s unaided
and 38.6s with Tenet. On the 59 shared successes, Tenet took longer on
44, by a median 7.5s across all pairs. Even when both authors left a
working diff untouched, the assisted author usually spent another
turn writing a test. [Measure that turn](research/interruptions.md#would-an-instant-review-have-been-enough)
before trying to make reviewers faster.

On the [earlier regression run](../workspaces/evals/studies/review.md#regression-suite),
Sol High verified 58/60 first submissions unaided and 56/60 with Tenet.
Tenet took longer on 49/55 shared successes. Median paired delay was
8.8s. The generic `callers` rule answered last in 56/63 reviews.
The assisted author finished 22/22 follow-up pairs, the unaided author 21.

### Earlier baseline

In the [2.9.2 comparison](../workspaces/evals/studies/agent-time.md#helping-the-author-finish),
both authors started from the same revision on 60 familiar requests across ten
Python packages. Only one got the contracts, skill and live reviews.

| Result | Unaided | With Tenet |
| --- | ---: | ---: |
| Verified first submissions | 57/60 | 56/60 |
| Median time including failures charged at 300 seconds | 19.9 s | 28.8 s |
| Verified through the next request | 21/22 | 21/22 |

Tenet verified 54 changes by run one, 55 by two and 56 by three. It took
longer on 50 of the 56 shared successes and 19 of the 21 shared follow-ups.
These tasks test selected behaviors. How much time or rework Tenet saves
on a team's own diffs and contracts remains open.

## Where did the time go?

On the earlier baseline's 56 shared successes the median paired delay was 7.6 seconds. Authors
included a test with every edit and waited a median 6.9 seconds beyond their
checks. Subtract each session's wait and the median delay falls to zero.
That assumes the same actions with an instant answer.

The [last successful call](research/evidence.md#find-the-wait) belonged to the
experiment's `callers` rule in 59 of 64 reviews. Even if it always finished
by the time the other rule did, the estimated median saving is 2.5 seconds.
Tenet would still take longer on 46 pairs. Trace the last call and the work
it held up before changing the reviewer.

Older [single-file repairs](#did-tenet-help-the-author) averaged 5.9 seconds
unaided and 13.0 with Tenet. The runner added 8.2 seconds reviewing and 4.8
editing. It measured neither concurrent work nor a complete session.

## What did the author do after a pass?

Compared with [2.9.1](../workspaces/evals/studies/agent-time.md#sol-high-on-package-changes),
authors submitted on the next turn after a correct pass 52 of 56 times,
up from 33 of 57. Only one edited again, down from 18. Both authors got new
test guidance. Concurrency and some checks also changed. The unaided author
sped up too.

An early editor repeated the whole skill and starter set, including a rule
for writing contracts on a Python edit. Showing titles led authors to open
rules repeatedly, crowding out source files. In 2.9.1 the assisted author
asked to open rules 120 times. In 2.9.2 it never asked in 444 calls.
Reviewers still got the rules in full.
[Inspect the actual turns](../workspaces/evals/README.md#inspect-a-turn)
when a change to the skill or editor adds work.

## What did the checks miss?

Five of the 64 first-attempt reviews passed drafts the grader rejected.
Two missed a comma in a SQL identifier list. The other three disagreed
with a faulty Markdown test.

- **An extra catch.** Both Boltons submissions passed the cancellation tests.
  Subtracting `complement({"dock"})` from `IndexedSet(["dock", "yard"])`
  raised `NotImplementedError` unaided and on the first assisted draft.
  Tenet caught it. In a fresh pair with the stronger test the assisted
  author handled subtraction before seeing a review.
- **A faulty expectation.** A [Markdown test](../workspaces/evals/studies/agent-time.md#checking-the-requests)
  expected a letter to disappear. Both saved submissions passed the replacement
  test. It exposed two earlier faulty passes. In a fresh run Tenet passed
  a patch that dropped a letter and the author timed out during correction.
  Keep the historical scores separate from these replays.
- **Useful work after a pass.** On [six partial changes](../workspaces/evals/studies/agent-time.md#starting-with-the-same-diff),
  both authors passed the independent checks on all six. Tenet verified five.
  One passing timer fix showed 89.9 seconds as 1.48 minutes. The author fixed
  that and three other results before review five timed out. A pass lets an
  author finish when the checks and the request agree.

## What made our own review take eight runs?

The first diff cleared on run three. Later edits took five more. Tenet found
two copies of the rule for starting a follow-up. It also kept asking for more
detail in the [module map](../.contracts/every-file-has-a-home.md).

On six small changes reviewed three times each, the shorter rule cleared
seven of nine harmless omissions and caught two of six misleading entries.
More instructions on tracing calls cleared five omissions and caught the
same number of misleading entries. Keep the shorter rule. Which specific
edit would send a reader to the wrong module?

An older 14-run review covered 13 trees. An accepted exception was marked
fixed and the same objection returned two runs later. Elsewhere, the author
started supplying the whole report while the grader still read only the first
few diagnoses. That made an old objection valid again. [Check the premise](research/interruptions.md#what-justifies-a-reversal)
before reopening a finding or reusing a dismissal.

## Did Tenet help the author?

In [54 single-file repair pairs](../workspaces/evals/studies/early.md#repairs),
**both authors saw the contracts**. Only one saw the review. That author
repaired 50 drafts against 45 unaided. All eight unique wins came from one
task, keeping a tie-breaker while removing an unused reverse option.
The unaided author passed every other task. Three assisted edits failed to
apply. These repeated variants tell us little about adopting Tenet as a bundle.

## What happened on the next change?

In [two runs of 16 workflows](../workspaces/evals/studies/early.md#two-runs-on-december-24)
only the first assisted author saw a review. Both changes passed in 30 pairs
with Tenet and 31 unaided. Unaided, a studio freeze left member-owned links
active. In the other direction Tenet missed downloads by suspended members,
and a correct stocktake finding led to a series of failed edits.

## What the saved runs revealed

In those 128 author sessions, all 39 experiments that returned results ran
on the final turn. The editor accepted a test and a submission together.
Authors had no turn left to act on the result. Three faulty drafts also
drew no findings in either run. [Check what the rule covered](research/evidence.md#check-the-rule-first)
before blaming the checker.

## What changed after 2.3.0?

On [12 incomplete patches](../workspaces/evals/studies/early.md#python-repair-results)
the 2.4 candidate verified eight submissions against four unaided. At the
turn limit both sides had working code on eight. Only two of five unique
assisted wins had a visible finding. Count working code, submission and
useful advice separately.

## Reviewing with models

A fresh checker sees the objection and reply together. Studies of repeated
arguments found that judges could be persuaded to reverse correct answers
and that presenting both sides together reduced that effect.[^judges][^replies]
In Tenet's [replay of 363 findings](../workspaces/evals/studies/early.md#false-alarms-on-real-changes)
on one repository, asking the checker to identify the consequence removed
about a third of false alarms at the cost of about one in 25 true findings.
Some judgments informed tuning. Check both losses and gains on new cases.

In 24 runs on eight real changes, listing surprising lines reduced findings
from 4.8 to 3.5 per run. Useful findings stayed near 0.7 and 0.6. None of the
11 distinct findings on a listed line was worth fixing. Perplexity can direct
attention. A finding still needs evidence that the change breaks a contract.

See [how to compare changes](evaluation.md) and [how to investigate a miss](research/index.md).

[^judges]: [Jagged Judges](https://arxiv.org/abs/2608.12645).
[^replies]: [Kim and Khashabi](https://arxiv.org/abs/2509.16533).
