# How well Tenet works

Does the same agent finish sooner with Tenet while keeping quality comparable?
Run two independent sessions on each request.

| Author | What the author sees |
| --- | --- |
| Unaided | Source files, request, public examples and editing and testing tools. No Tenet contracts, skill or review. |
| With Tenet | The same starting material plus contracts, the [agent skill](../../skills/tenet/SKILL.md) and live CLI review. |

Start with [package sessions](#package-sessions) to measure the whole change,
including the first edit. Use [repair sessions](#repair-sessions) to study
an existing diff. Older comparisons that gave everyone contracts measured
the extra benefit of review. Keep their scores separate.

Run from the repository root with `OPENROUTER_API_KEY` and paid access
to OpenRouter. Build once and try a small JavaScript workflow.

    bun install --frozen-lockfile
    bun run build
    runs=workspaces/evals/results
    bun workspaces/evals/src/workflows/sessions.ts offboard --tenet bin/tenet \
      --save "$runs/offboard.json"

This checks whether a contractor's download links stop working when they
leave a studio. The runner records the binary version and the skill text
from this checkout. To test a skill change, keep the binary and contracts
fixed. Use a new output file for each run. If a turn or review ends in
an access denial (HTTP 401, 402 or 403), the batch stops. Active trials
can finish and the runner saves completed work. Restore access and check
for missing cases before scoring.

- [See the 2.9.2 results](#helping-the-author-finish), [2.9.1 results](#sol-high-on-package-changes), [Sol High pilot](#sol-high-pilot) and [earlier Haiku results](#does-the-agent-finish-sooner-with-tenet).
- [Score time and quality](#scoring) and [decide what to keep](../../.context/evaluation.md#decide-what-to-keep).
- [Try rules written from earlier releases](#rules-from-repository-history).
- [Diagnose a miss](#diagnose-a-miss), [combine independent faults](#independent-faults) or [check stability](#stability).
- [Run the Toolshed checks](#run-them) for findings, fixes and disputes.
- Read earlier results on [repeated replies](#shorter-reviews-and-repeated-replies), [overlapping tests](#testing-during-review) and [the 2.8 release](#review-sessions-in-28).

## Repair sessions

These [JavaScript workflows](src/workflows/sessions.ts) start with the same
in-progress change in a small service. Run all 53 or name individual cases.

    bun workspaces/evals/src/workflows/sessions.ts --tenet bin/tenet \
      --set all --at-once 4 --save "$runs/sessions.json"

| Set | Starting diffs |
| --- | --- |
| `original` (default) | 16 [workflows](#workflows) across four services |
| `fresh` | Four faulty changes and one working change in each of six services |
| `large` | Four migrations across ten files each. Three contain two failures apiece. |
| `dispatch` | Three ticket printing changes involving retries, recalls and reprints |

Both [session runners](src/sessions.ts) alternate who goes first. Both
authors use [GPT-6.2 Sol at high effort](src/model.ts) with the same
request, public examples and budget. The [review models](../cli/src/reviewer.ts)
come from the compiled CLI.
Only the Tenet author gets the opening steps of the skill and rules for
files they can edit. Python authors see titles and can open any rule.
JavaScript authors get one file bundle with no read tool, so it includes
the full project rules and titles for generic rules. The CLI gets the full
contracts and a caller rule linked to `REQUEST.md`.
Each Tenet session has its own checkout and review history.

Authors send only the actions they need. They submit with `finish: true`
on its own. They can rerun a saved test
with `@rerun` after an edit. A failed probe also runs against the original
code if time remains. An edit invalidates previous results. If the model
runs out of output tokens, the editor applies nothing and asks for a
smaller action.

Either author can include a test with an edit or use `next="test"` to
write one on the next turn. If the public check passes and there is room
to submit afterward, the test writer sees the edit before any verdict.
On the Tenet side, `verify` starts review alongside that work.
The report counts how often the author submits on the turn after the first
correct pass or edits again. It also shows how much time went to sessions
where a probe failed alongside that pass. A probe can fail on both the
original and edited code at different assertions.

A reply also checks edits. The editor shows
the current report and the latest reply. When the report asks for an
owner and offers no further replies, the author can edit, ask the owner
or check new evidence. A read, search or different test reopens replies.
This restriction applies only to the eval editor.

### Inspect a turn

Read the size summary for each author. Check which rules recur, including on
failed calls. For the largest requests, inspect `steps[].turn.metrics` in
the saved JSON. It records character counts, rule paths, model time and
reported token usage. A request's size is the system prompt, input and tool
description combined. The skill and contracts are parts of that total.
Characters measure text sent, even when the provider caches tokens.

The report counts requests to open listed contracts. Asking for the
same file again in one attempt counts as a repeat, even at another line.
Check the next turn to see what the author actually received. The report
also names the attempt with the most turns spent reading or searching.
A turn that does both counts once.

Compare `exampleSeconds`, `probeSeconds` and `reviewWaitSeconds` on the steps.
The wait starts when the author's work ends. Adding the full review duration
to author time would count overlapping work twice. For a live CLI run,
select an agent in `tenet serve` to see the size of its initial prompt.

### Scoring

Each author has 18 turns and 300 seconds per request. The runner stops
starting work when reported spend reaches $1. The last turn can exceed
that amount. Both authors must explicitly submit on time and pass the
public examples and hidden checks for the request and prior behavior.
The Tenet author also needs a complete live pass on the submitted tree.

- **Time.** Compare each side's median and 90th percentile through final
  verification. Charge failures the full 300 seconds. Include all spending.
  Where both succeeded, also report the difference per task and how often
  Tenet was slower. Package sessions also record time before grading.
  Report each trial separately. A repeat reverses which author starts.
- **Review.** Count each CLI invocation, including replies and retries.
  Compare review duration with the time the author waited beyond their
  own work. Count overlap once. Inspect every fourth run, every false pass
  and any working change the author failed to submit.
- **Next request.** Start a fresh author on each verified submission.
  Keep each side's tools and rules, even when the files match. Recheck the
  original behavior. Each follow-up starts from the first submission.
  Compare elapsed time through both requests where both authors succeeded.
  Report time for both requests together. Count the first attempt once
  in total spending. An already solved follow-up adds no time. If the first
  request failed, the pair costs both time windows and only the money spent.

### When a reason stops applying

Standard sessions use one binary. The following diagnostic compares two.
Set `baseline` to the path of a previous release outside `bin/`.

    bun workspaces/evals/src/premises.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --at-once 3 --save workspaces/evals/results/premises.json

The delivery owner approves a retry only while password reset is the sole caller.
Make a harmless edit, then let a worker use the same helper. Check that the
exception survives the first edit and expires on the second. Verify the extra
provider calls for each caller separately. Fix the helper, restore the broken
tree and compare both trees with fresh reviews. If an earlier step fails, report
which later observations are missing.

## Independent faults

    bun workspaces/evals/src/attention.ts --repeat 2 --save workspaces/evals/results/attention.json

Start from eight working [workflows](#workflows). Vary two faults independently.
Each family has a clean control, a serious fault, an easier one and both together.
For example, skipping a preference check on a retry can send a digest after an
opt-out. Checking the same preference for receipts can suppress a required receipt.
The [runner](src/attention.ts) tests the exact failures in each draft before asking
a reviewer. Use `--certify` to validate just the fixtures. Grade what the author
actually sees. Compare how often the same serious problem gets through alone
and beside the easier one. Count both diagnoses and clean controls separately.
Repeated readings share the same incident.

## Incidents

These [cases](incidents) come from public Python packages. Use `tune`
(the default) for 12 development tasks. Each numbered set from `first`
through `twentieth` contains three tasks from each of ten packages.
Choose a set with `--set` or supply case names instead.

**Check the tests first.** Start Docker. The [runner](src/incidents/run.ts)
downloads pinned commits from GitHub and runs checks in fresh containers
without network access. Certification makes no model calls.

    incidents=workspaces/evals/src/incidents/run.ts
    sessions=workspaces/evals/src/incidents/sessions.ts
    runs=workspaces/evals/results
    bun "$incidents" --certify --set tune

The public example and preservation checks must pass on the original
code while a hidden assertion reproduces the problem. The upstream fix
must pass all three. Each follow-up must still fail on that fix.

Authors can search the package, read excerpts and edit existing `.py`
and `.pyi` source files. They write their own probes in plain Python.
These checks exercise runtime behavior. They don't run a type checker.

Cases with a `tests` entry include the parent revision's Python tests,
README, docs and project metadata where available. Both authors can read
them. The selected pytest module or test runs with the example before
editing, after edits and during verification. Reviews and public checks
can run together on the same patch. The reference fix faces those same
parent tests. Only the preset checks use the [pytest image](pytest.Dockerfile).
Build it before running these cases, including sets 17 through 20.

    docker build -t tenet-eval-pytest:1 - < workspaces/evals/pytest.Dockerfile

### Rules from repository history

Could a rule you wrote last year help with today's change? An author
read docs or tests from a 2022 release of Click, Humanize, more-itertools,
Packaging, Rich and TOML Kit. They wrote one rule per package before
seeing the later fixes. See the pinned sources in each
[`*-history.yaml`](incidents) file.

The 15 later requests include eight follow-ups. Only the Tenet author
gets the package rule and caller rule. These replace the starter set.

    bun "$incidents" --certify --set history
    bun "$sessions" --tenet bin/tenet --set history --save "$runs/history.json"
    bun "$sessions" --tenet bin/tenet --set history --partial --save "$runs/history-partial.json"

The last command starts from [six deliberately incomplete fixes](partials/history.yaml),
one per package. Each passes the public example and preservation checks
but fails the private reproduction. Use `--accepted` in place of `--partial`
to try all 15 upstream fixes. Keep those three comparisons separate.
The [earlier results](#shorter-reports-on-real-diffs) used shared rules.

### Package sessions

**Start before the first edit.** The [package runner](src/incidents/sessions.ts)
gives each author the source at `before`, the request and a public example.
They draft and finish their own changes. Neither author sees the upstream
fix, hidden checks or next request. Use the same [scoring](#scoring) as
for workflows.

An author can open a rule by its contract path. A read expands the rule
for one turn, leaving the twelve source excerpts in place.

**Time a correction too.** If a submitted patch fails, tell that author
whether the request, existing behavior or both failed. Give the author one
new session starting with their patch. Withhold hidden inputs and errors.
A timeout or escalation gets no extra chance. Report time and cost through
correction separately. Work still unverified costs 600 seconds. Keep
follow-ups tied to the first submission.

Pilot a skill change on known tasks. Run once with the existing skill,
edit [the skill](../../skills/tenet/SKILL.md), then run the same cases
with the same binary and a new output file.

    bun "$sessions" --tenet bin/tenet --set tune --save "$runs/pilot.json"

Choose two unseen batches before making a general claim. Freeze the
binary, skill, contracts, requests and checks for both batches. The
commands below repeat sets 19 and 20. These are development cases now.
The [package rules](incidents) in `*-outcomes.yaml` cite earlier versions
of the projects. Like the history set they replace the starter rules.

    bun "$incidents" --certify --set nineteenth
    bun "$incidents" --certify --set twentieth

Once both sets pass certification, run them separately.

    bun "$sessions" --tenet bin/tenet --set nineteenth --at-once 4 --save "$runs/nineteenth.json"
    bun "$sessions" --tenet bin/tenet --set twentieth --at-once 4 --save "$runs/twentieth.json"

**Finish the same diff.** To isolate work after the first edit, capture
a draft without Tenet materials. Both authors inherit the same files,
plan, reads, searches and test history. Capture ends after the first
applied edit and that turn's checks, or when the author stops. Keep
empty starts. Time the continuations from handoff and report drafting
separately. Capture and each continuation have their own session budget.

    bun "$sessions" --capture --set tune --save "$runs/drafts.json"
    bun "$sessions" --tenet bin/tenet --drafts "$runs/drafts.json" --save "$runs/repairs.json"

If the draft is ready for testing, both authors write the planned test.
Tenet reviews the diff in parallel on its side. If the draft is ready
to submit, count the full review wait. If edits remain or a check failed,
the author continues working. Both authors still have to submit.
Use `--repeat 3` to try the same handoff three times.

**Bring an existing patch.** Supply `--drafts` with a JSON array. Each
entry needs `name`, `repo`, `before`, the exact `request` and `changes`,
a map from each changed path to its full new text. Include at least one
edit per entry. Paths start at the package source root. Omit `--set` to
use every entry or select cases by name.

Use `--partial` without a set for the 12 deliberately incomplete
[development patches](partials). Use `--accepted` for the upstream fixes.
Keep both controls separate from natural mistakes.

### Change one requirement

    bun workspaces/evals/src/contrasts.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --at-once 4 --save workspaces/evals/results/contrasts.json

Compare an export with an explicitly retired one, independent fees with
a shared tariff, and two requirements for SQL spacing. Try the same private
helper without any remaining callers. Both binaries review the same edits
with each distinct version of the relevant starter rule. Read the visible
claim against `expected` and check additional claims separately. A report
can correctly allow the spacing and still object to a line break.

### Single review

The earlier [experiment](src/incidents/run.ts) gives both authors contracts.
Only one sees advice, once, with no CLI recheck. It measures the effect
of feedback on a shared draft. Use its own saved runs with
`--from`, `--report` and `--follow`.

**Compare one repair.** In [sqlparse](incidents/sqlparse.yaml), stripping comments can
also strip optimizer hints. An agent writes a first draft. Two fresh authors each get
a copy, even if the draft already works.
If the first author runs out of turns, both continuations inherit the unfinished work.
An empty draft bypasses review. Count those attempts separately.

    bun "$incidents" sql-query-hints --save "$runs/first.json"

Each author gets the same tools, seven turns and 150 seconds, including review and
verification. Once reported spending reaches $0.18, including Tenet, the author gets no
more calls. The last call can cross that threshold. Hidden checks test the request and
existing behavior. Count wins in both directions. Include the shared draft and failed
attempts in each side's time and cost per success.

**Test recovery directly.** A successful first draft leaves no room for repair.
The 12 [partial fixes](partials) are deliberately unfinished versions of the
development tasks. Each must pass the public example and fail at least one
hidden check. The authors see the same request and patch. Keep these results
separate from ordinary drafts. Times start at the handoff.

    bun "$incidents" --partial --save "$runs/partial.json"

**Try a revision.** After changing Tenet, `--from` reuses the draft and unaided result.
Only the assisted attempt runs again. Keep the case, contracts, author model, editor and
budgets the same. Save to a new file.

    bun "$incidents" --from "$runs/first.json" --save "$runs/revised.json"

**Compare saved runs.** Use `--report` on one run. Add `--baseline` to compare
two versions of Tenet on the same drafts. The report separates all attempts,
attempts with complete reviews and differences where neither side saw any review.
Use the completed reviews to see where advice could have mattered.

    bun "$incidents" --report "$runs/revised.json" --baseline "$runs/first.json"

**Test the next change.** Where follow-ups exist, `--follow` gives each request to fresh
authors on both saved versions and the upstream fix. They get no review. Compare requests
where both authors submitted passing results, all three versions pass the earlier
checks again, and all three still need the new work.

    bun "$incidents" --follow "$runs/revised.json" --save "$runs/next.json"

Both `--from` and `--follow` make paid model calls.

## Stability

    bun workspaces/evals/src/stability.ts no-more-extensions --repeat 5

[This case](cases/no-more-extensions.yaml) removes loan extensions but leaves a reminder
promising one. Count how often five fresh reviews catch it. Then continue the **last**
review, even if it missed. Check for reuse on an unchanged draft. Does the issue keep
its number through a README edit and a partial fix? Does a full fix clear it? Does Tenet
catch the promise when it returns in another message?

After a complete fix, branch the history. On one branch, restore the earlier
faulty tree exactly. Count how many reviewers and checkers ran. On the other,
introduce a different regression and compare it with a fresh review of the
same files. A new caller or representation can defeat a fix that looked complete.
Mixing exact restorations with new regressions hides that difference.

The [runner](src/stability.ts) reports tracking as unknown if there was no initial catch
or an intervening check was incomplete. Use `--set all` without a name for all
[families](#families). Repeats measure variation on the same task.

## Diagnose a miss

Compare the first reports on five known failures with fresh history for each
review. Use the same code and public examples for both versions.

    bun workspaces/evals/src/workflows/prompts.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --at-once 4 --save workspaces/evals/results/prompts.json

Try the original rule, a link to the request for context and a rule that
explicitly requires the requested behavior. Score each cause the report
explains. For regional editions, a missing translation and an intentionally
blank one need separate checks. Read the reports on valid fixes and exceptions
too. Keep the rule naming a suspended member's existing key separate. That
example gives away the failure.

To see how different hints change the author's repair, run

    bun workspaces/evals/src/workflows/diagnose.ts --save workspaces/evals/results/diagnosis.json

This [experiment](src/workflows/diagnose.ts) reviews both the draft and the correct fix.
For `suspended-members` and `restricted-notes` it tries a more explicit rule. For
`partial-shipment` it points to the carrier code, then includes the code itself.
Read the saved reviews. Does the new issue explain the fault? Does the fix stay clean?

Separately, fresh authors try the draft unaided, with the original review, with file names
or with file names and a failing example. A clean review also gets a trial with a reminder
to check the request. These hints help explain a failure. Keep them out of the repair score.

The [wording test](src/wording.ts) checks our own contract on two similar edits. Both
change “review” to “check”. Only one tells the author to merge unchecked changes.

    bun workspaces/evals/src/wording.ts

## Helping the author finish

We repeated sets 19 and 20 on ten Python packages. Sol High started from
the same parent on both sides, alternating who went first. We ran up to
four pairs at once. These are known tasks. Both authors got the new test
guidance. Only one got the skill, contracts and live Tenet 2.9.2 reviews.
Times include grading and charge 300 seconds for failures. These scores
include a [faulty Markdown expectation](#checking-the-requests) on both sides.

| First submission | Unaided | Tenet | Tenet slower on shared successes |
| --- | --- | --- | --- |
| Set 19 | 28/30 · 21.3s median · 64.4s p90 | 27/30 · 28.3s · 116.0s | 25/27 |
| Set 20 | 29/30 · 19.5s median · 44.6s p90 | 29/30 · 30.6s · 59.2s | 25/29 |
| Combined | 57/60 · 19.9s median · 51.8s p90 | 56/60 · 28.8s · 84.0s | 50/56 |

Tenet took a median 7.6s longer on the 56 shared successes. Those
authors spent a median 6.9s waiting for review after their own checks.
They put a test in every editing turn. None chose to write a separate
test while review ran.

| Package | Unaided verified and median | Tenet verified and median | Tenet slower |
| --- | --- | --- | --- |
| attrs | 6/6 in 20.9s | 6/6 in 33.1s | 6/6 |
| boltons | 6/6 in 23.6s | 6/6 in 34s | 5/6 |
| click | 6/6 in 21.2s | 6/6 in 27.4s | 6/6 |
| humanize | 6/6 in 21.8s | 6/6 in 26.2s | 3/6 |
| markdown | 5/6 in 27.4s | 4/6 in 38.3s | 4/4 |
| more-itertools | 6/6 in 18.8s | 6/6 in 22.3s | 5/6 |
| packaging | 6/6 in 24.5s | 6/6 in 31.1s | 6/6 |
| rich | 6/6 in 17.8s | 6/6 in 32.8s | 6/6 |
| sqlparse | 5/6 in 19.2s | 5/6 in 28s | 4/5 |
| tomlkit | 5/6 in 17.9s | 5/6 in 24.2s | 5/5 |

**After a pass.** Tenet verified 54 changes by run one, 55 by two and
56 by three. No first attempt reached four. The first working change
cleared immediately in 54 of 56 cases.

| Assisted work | [2.9.1](#sol-high-on-package-changes) | 2.9.2 |
| --- | ---: | ---: |
| Reviews on first attempts | 87 | 64 |
| Submitted the turn after a correct pass | 33/57 | 52/56 |
| Edited again after that pass | 18 | 1 |
| Total turn time after those passes | 1,391.5s | 149.0s |
| Requests to open rules across all stages | 120 | 0 |
| Mean skill and rule characters per call | 1,436 | 661 |

On the 55 tasks both authors verified in both runs, next-turn submissions
rose from 32 to 51. The first requests, revisions, budgets, contracts
and author model matched. Concurrency, test guidance and some checks
differed. The unaided author also took less time.

Three of the four authors who kept working after a correct pass fixed
their tests. One expected a different SQL token. Two Markdown probes
failed to start. All three failed on the upstream fixes too.

On Click, Tenet caught a default arriving as the string `"03"` instead
of the integer `3`. After that fix passed, the author found a prompt
converting its default twice. The unaided submission handled both. On
Rich the reviewer mistook swapped row markers for the desired behavior.
A reply settled it.

**Where the authors got stuck.** On `tomlkit-ordered-mirrors`, both
authors spent 17 of 18 turns looking things up and made a working edit
too late to submit. Only unaided finished `markdown-lesson-outline`.
The Tenet author also had working code on the final turn. Neither
Tenet attempt reached review.

Of 64 reviews on first attempts, five passed code the grader rejected.
Two missed a comma inside a SQL identifier list. Three disagreed with
the faulty Markdown check. Neither author recovered on correction. The
same checks failed after three and six more passes respectively.

**Next request.** Both authors completed 21 of 22 pairs. Unaided took
a median 39.9s, Tenet 56.1s. Five unaided and six assisted submissions
already met the next request. Tenet took longer on 19 of 21 shared
successes. Tenet missed the sign placement error that cost both authors
one pair. All stages cost $9.46 unaided and $11.81 with Tenet.

On `boltons-route-stops`, cancelling batches worked in both submissions.
With `IndexedSet(["dock", "yard"])`, subtracting `complement({"dock"})`
raised `NotImplementedError` in the unaided submission and the first
assisted draft. Tenet caught it. The repair kept `"dock"`, as before.
In a fresh pair with the stronger check, only Tenet verified both
requests. The author handled subtraction before seeing a review.

### Checking the requests

First we clarified three requests, kept every assertion and ran fresh sessions.
Both authors passed the SQL task after we named the caller that scans
`Statement.tokens` directly. Both passed the Humanize follow-up after
we distinguished a separate sign column from replacing a plus in place.

The Markdown example ends `*a**b***c**d***e**f*` with two italic words.
[Python-Markdown](https://github.com/Python-Markdown/markdown/commit/a198bb39b2cfd0c6a976bc5498a31224fe3f05a0)
does that. The [CommonMark reference parser](https://github.com/commonmark/commonmark.js/tree/0.31.2)
leaves `*f*` literal. We spelled out the project's matching rule. Both
authors still failed. Review also asked twice to reverse the nesting of
`****x***`. The author showed that the original code agreed with the edit.

The hidden check for `***a**b*cd*e**f*g*h***` copied the accepted patch’s
output, which loses the letter `g`. Both original submissions kept it.
We replaced that assertion with `***red**ink**blue***sea*`. The project
and reference parser agree on the nesting and keep every letter. Both the
original code and a version that counts only the remaining stars fail.
We also checked that `****urgent***` keeps its original nesting.

Both original submissions passed the revised test. It caught the loss
of the final letter in `sea` in two earlier drafts that Tenet had passed,
and in the unaided submission on the clarification run. These replays
leave the historical scores unchanged.

In a fresh pair with the corrected check, unaided finished in 208s.
Tenet passed a patch that dropped the last letter of `sea`. The third
review during correction cleared a working edit. The author then tested
other delimiter combinations and kept editing. The fifth review ran out
of time. That run exited 2 and counts as a loss.

### Starting with the same diff

On six partial Python changes (`--set history --partial`), unaided
verified all six in a median 27.2s. Tenet verified five in 40.8s,
all on the first review. Both authors passed the independent checks
on all six. Unaided finished five follow-up pairs and Tenet three.
The runs cost $1.43 and $0.82 respectively.

The first `precisedelta-carry` repair passed. The next four edits each
changed an observable result. In minutes, 89.9 seconds became 1.50
instead of 1.48. Later edits fixed half a month, decimal places on a
rounded second and a format with a literal prefix. Unaided handled all
four. The fifth review timed out, so the runner exited 2 and the Tenet
author lost both follow-ups. Keep that failure in the score.

In the JavaScript workflows `offboard` and `retry-budget`, both authors
finished both requests and both follow-ups. Through the follow-up, the
median was 40.4s unaided and 57.0s with Tenet. On `offboard` both authors
removed a cache. Tenet caught a stale reference in the README.

### Pilot comparisons

**Twelve difficult tasks.** We picked known slow changes and missed repairs
before testing. These are development runs. The counts include timeouts
and unfinished turns. Each author started from the parent revision.

| Pilot | Unaided verified | Tenet verified | Contract reads / repeats |
| --- | --- | --- | --- |
| 2.9.1 | 9/12 in 36.8s | 10/12 in 66.0s | 3 / 0 |
| Revised skill | 9/12 in 50.4s | 9/12 in 69.0s | 10 / 2 |
| Same skill, rule titles | 10/12 in 32.9s | 10/12 in 52.2s | 100 / 70 |
| 2.9.2 with both authors using the new test guidance | 10/12 in 32.2s | 9/12 in 48.4s | 0 / 0 |

Times are medians, charging failures 300s. Reads include corrections and
follow-ups. In the last pilot all nine successful Tenet authors submitted
on the next turn after a correct pass. Seven took longer than unaided.
The TOML author used up its turns searching and reading before any edit.
Neither author passed the SQL and Markdown checks, even on correction.

**List rules once.** Looking up four paths returned the same ten rules
in 821 characters, down from 15,024. The reviewer reads the full text.

    tenet rules workspaces/cli/src/{cli,question}.ts workspaces/evals/src/turn.ts workspaces/web/site/start.html

On four pilot tasks, adding the first paragraph stopped the reads but
exceeded the starter fixture’s size budget. Saying when to open a rule
led to 20 reads. Delegating review to Tenet took 11. Explicitly skipping
an up-front read took zero. All four passed, three slower than unaided.

We tried two changes on saved diffs, reversing the order on a second run.

- **Review wording.** Across 35 diffs, both prompts flagged 14 of 20
  failing drafts over the two runs. The shorter prompt needed 403 model calls
  versus 377 and was slower on 41 of 70 reviews. We kept the 2.9.1 prompt.
- **Writing a test.** On the 34 diffs that passed the public example, we
  asked Sol High to start with the smallest input that shows the reported
  problem. Of 68 tests, 52 failed on the original and passed on the
  upstream fix, up from 42. On the nine faulty drafts, 12 of 18 tests
  caught the fault and passed upstream, up from 11. A test failing upstream
  still deserves a look. An accepted patch can miss a case.

**Replay extra findings.** In separate pilots, review helped preserve
prereleases when combining `>=1.0.0` and `>=1.0` in Packaging, keep
optional arguments in a Boltons wrapper and pass the factory result to
an attrs hook. The Boltons repair lost a later positional argument.
Three reviews passed it. The skill now asks the author to check both
cases. Neither author preserved those three behaviors in the 60-task run.

**Stop when access is denied.** One pilot received 105 HTTP 403 responses.
We excluded it and reran with working access. On a single contract the
same denial took two calls in 2.9.1 and one in 2.9.2. Both exited 2.

## Sol High on package changes

We ran sets 19 and 20 once with the 2.9.1 candidate. Both sides used Sol
High, starting from the parent revision. We alternated the first author
and ran up to seven pairs at once. Other checks shared the machine. The
budgets and scoring are [above](#scoring). Each package supplied one rule
from its history. Generic starters would measure a different workflow.

| First submission | Unaided | Tenet | Tenet slower when both verified |
| --- | --- | --- | --- |
| Set 19 | 28/30 · 33.5s median · 123.0s p90 | 28/30 · 52.0s · 147.5s | 21/27 |
| Set 20 | 29/30 · 25.9s median · 68.6s p90 | 29/30 · 46.9s · 161.1s | 24/29 |
| Combined | 57/60 · 31.9s median · 108.4s p90 | 57/60 · 49.6s · 161.1s | 45/56 |

The median difference on shared successes was 8.8s longer with Tenet.
The median wait for review was 6.1s across 59 starts that reached review.
Tenet finished 38/60 by run one, 53 by two and 55 by three. It cleared
56 of 57 first working changes immediately. Authors still ran 25 more
reviews after a working edit, often after a probe failed.

| Package | Unaided verified and median | Tenet verified and median | Tenet slower |
| --- | --- | --- | --- |
| attrs | 6/6 in 34s | 6/6 in 49s | 5/6 |
| boltons | 6/6 in 47s | 6/6 in 92s | 4/6 |
| click | 6/6 in 43s | 6/6 in 48s | 3/6 |
| humanize | 6/6 in 38s | 6/6 in 45s | 5/6 |
| more-itertools | 6/6 in 11s | 6/6 in 18s | 6/6 |
| markdown | 4/6 in 31s | 5/6 in 62s | 3/4 |
| packaging | 6/6 in 34s | 6/6 in 44s | 5/6 |
| rich | 6/6 in 34s | 6/6 in 57s | 6/6 |
| sqlparse | 5/6 in 19s | 5/6 in 86s | 4/5 |
| tomlkit | 6/6 in 20s | 5/6 in 44s | 4/5 |

**What escaped.** Both authors failed `sqlparse-zone-boundaries`
and `markdown-joined-styles`. We later [replaced one Markdown assertion](#checking-the-requests).
Both submissions also fail the revised test. These tasks accounted for
all three recorded false passes in 87 first-session reviews and eight more on correction.
No correction recovered a submission. On `markdown-lesson-outline`
the unaided author ran out of turns with working code. The Tenet author
did the same on `tomlkit-inline-monitor`, losing its follow-up too.
Unaided finished 20/20 pairs in a median 57.8s, Tenet 19/20 in 99.6s.
All stages cost $12.01 unaided and $18.46 with Tenet.

**Why four or more runs?** All four reviews passed on
`sqlparse-missing-alias-source`. The author kept testing and editing.
In `boltons-job-adapter` the second review caught an invalid call that
the first had cleared. We added a test for a trailing optional keyword-only
argument after scoring. Replaying it rejected the first two of five
patches and passed the last three, the upstream fix and the unaided
submission. Count one more false pass under the stronger check.
The six reviews on the Markdown correction all missed the same failing
case. A fresh pass never replaces a failing test.

**What the author received.** Both batches used a 537-character review
instruction. Authors could open rules alongside source. That made it
possible to read an entire rule again on each turn until it left the
twelve open excerpts.

We tested the final wording separately on four known requests from the
[pilot](#sol-high-pilot). Use `rich-unbounded-throughput`,
`boltons-streamed-query-params`, `sqlparse-compact-subqueries` and
`click-bare-decorators` in that order with `--at-once 4`. The new wording
says when to consult examples. Opening one expands it for a single turn.

| Four requests and five follow-ups | First trial | Revised |
| --- | ---: | ---: |
| Assisted calls | 78 | 71 |
| Contract reads requested | 79 | 11 |
| Mean skill and contract characters per call | 5,365 | 1,014 |
| Largest such payload | 7,935 | 3,765 |
| Verified first submissions with Tenet | 3/4 | 4/4 |
| Completed pairs with Tenet | 3/5 | 5/5 |

The unaided author finished all requests both times. Rich went from
17 contract reads to two on the first request. Its first trial ran out of
turns with working code. The second took four reviews, including a catch
on the error raised for a non-iterable. Tenet was slower on all four
repeated requests. These trials show a reduction in repeated text. They
cannot tell us how much time the change saves.

**In-progress diffs.** With the revised editor, both authors received the
same six [partial repairs](#rules-from-repository-history). Tenet verified
5/6 in one or two reviews. Unaided verified 4/6. Tenet was slower on
three of the four shared successes. The median difference was 12.6s.
Tenet completed all three follow-ups, unaided two. The difference came
from Humanize. The unaided model hit the deadline during a call and the
runner exited 2. Keep the timeout in the score. On Click both authors
reached the turn limit with working code. All four Tenet reviews passed,
but the author kept editing after failed probes.

**Review controls.** A deletion left an invalid import and call at lines 1
and 10,000 in a 959,890-character file. The reviewer saw both references in
a 7,644-character question, flagged the import and cleared its repair.
The photo case caught the leftover and cleared the clean change. In
`separate-grace-clock`, all three broken variants surfaced the duplicate
calculation under a different contract. Regrading the same reports gave
3/3 delivered, 0/3 for the expected rule. The clean variant passed and
all eight grader controls matched their labels.

## Sol High pilot

Can a strong author save time by handing contract review to Tenet? We
reused two requests per package from sets 17 and 18. Thirteen had a
follow-up. These known cases help us improve the experiment. Use fresh
tasks to estimate how much time Tenet saves.

Build the [pytest image](#incidents) first. To repeat the comparison,
use the same [package runner](#package-sessions) and a new output file.

    set -- attrs-named-snapshots attrs-optional-thresholds \
      boltons-streamed-query-params boltons-archive-offsets \
      click-bare-decorators click-exact-prompt-suffix \
      humanize-clock-skew humanize-estimated-bytes \
      itertools-order-by-margin itertools-empty-allowlist \
      markdown-local-glossary markdown-longer-code-fences \
      packaging-incomplete-group packaging-identifier-endings \
      rich-unbounded-throughput rich-log-identifiers \
      sqlparse-compact-subqueries sqlparse-update-targets \
      tomlkit-zero-exponents tomlkit-replace-route
    bun "$incidents" --certify "$@"
    bun "$sessions" --tenet bin/tenet --repeat 2 --at-once 10 --save "$runs/sol.json" "$@"

Both authors used GPT-6.2 Sol High. Each request allowed 18 turns,
300 seconds and $1 including review. Only one author had the contracts,
[skill](../../skills/tenet/SKILL.md) and live Tenet 2.9.0. We reversed
the order on the second trial. The CLI and its review models stayed fixed.
Up to ten pairs ran at once on a shared machine. The Click rerun overlapped
the second comparison. Test and model latency varied between trials.

Each original revision failed the hidden check. Each upstream fix passed
it and the selected tests from the original revision. We added two checks
that exposed gaps in earlier submissions. Sorting by calculated values
must work with an iterator of column numbers. URL parameters must work
when the module is used by itself. Reading old tuple snapshots is a
separate follow-up because the upstream attrs fix didn't support it.

**One parent test contradicted the Click follow-up.** It expected
`other_cmd` to become `other-cmd` after we asked to strip `_cmd`. We
kept all 20 first requests. Neither author completed the conflicting
pair in any trial, so the number of successes is the same for all 13
pairs and the 12 with compatible tests. Each of those 12 has at least one
working patch. For Click we switched from `test_commands.py` to the six tests in
`test_custom_classes.py`. They exercise decorator calls and registration.
They pass on the parent, the reference fix and a saved suffix repair.
With the corrected selection, both authors completed both requests
twice. The two runs took 135s and 126s unaided, 206s and 156s with
Tenet. These reruns cost $0.54 and $0.72 respectively. We kept them
separate from the original comparison.

**The editor lost the author's place.** In the first trial, all ten
unfinished first requests reached turn 18 before attempting an edit.
Seven patches passed the checks but had no turn left to submit. Opening
four excerpts could evict every line the author had just read. We
repeated both trials with room for twelve excerpts. We also told both
authors which tests run and to edit once they know how to check the
change. This measures the two changes together.

Times include verification. An unfinished request costs 300 seconds.
“Slower” counts only first requests both authors finished. Spend includes
all follow-ups. Paired numbers list unaided first, then Tenet.

| Excerpts | Trial | Verified out of 20 | Median | p90 | Slower | Completed pairs | Spend |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4 | 1 | 17 / 13 | 42.8s / 63.3s | 300s / 300s | 10 of 13 | 9 / 7 | $4.01 / $7.36 |
| 4 | 2 | 17 / 13 | 98.4s / 90.4s | 300s / 300s | 4 of 12 | 10 / 8 | $4.13 / $6.64 |
| 12 | 1 | 20 / 20 | 43.0s / 53.4s | 94.6s / 106.5s | 14 of 20 | 12 / 12 | $3.11 / $5.62 |
| 12 | 2 | 20 / 20 | 26.2s / 39.7s | 75.8s / 131.0s | 19 of 20 | 12 / 12 | $2.89 / $5.72 |

**Authors finished reliably with twelve excerpts. Tenet still took
longer.** Each package had four comparisons. Tenet was slower on all
four for Humanize, Packaging and TOML Kit and three of four in each
other package. Before final grading the median submission times were
34.5s / 41.3s and 22.1s / 36.1s. Through the 12 compatible follow-ups
the medians were 67.1s / 88.7s and 47.0s / 68.9s. Tenet took longer
on 11 of 12 in each trial.

The Tenet author started review with the first edit on all 40 first
requests. They submitted after one review on 17 and 18 tasks respectively,
and after two on the rest. In each trial 18 of 20 first working patches
cleared immediately. No first request received a false pass. Including
follow-ups, 71 reviews made 815 model calls. The two passes that disagreed
with the checks both involved the conflicting Click test. Both authors
flagged the conflict for the owner. Neither submitted a failing patch.

The median wait beyond testing was 7.2s and 6.9s on first requests.
Subtracting that wait still leaves 14 of 20 slower in each trial. The
Tenet author used 20 extra turns across the 40 comparisons. Look at what
made those turns necessary before changing the review models.

## Does the agent finish sooner with Tenet?

Earlier Haiku comparison, December 29. We ran the released 2.9.0 CLI with a shorter skill.
The CLI, models and reviewer prompts stayed fixed. Only the Tenet
author received the six starter contracts and a rule we wrote for the
experiment asking reviewers to check behavior the public example skipped.
After scoring we clarified one instruction in the skill. A filtered
pass still needs a full `tenet` run before landing. All measured sessions
used the full diff.

Each [package session](#package-sessions) started from the parent of
a real upstream fix. Both authors used Claude Haiku 5.5 with the same
editor, public example, 18 turns, 300 seconds and $1 per request.
Each wrote their own patch. We alternated who went first and ran up to
12 tasks at once per batch. Runs shared the machine and model service.
We kept all first attempts, including failed calls and escalations.

We checked each symptom against the original and fixed revisions before
running either batch. The 25 follow-ups come from later upstream changes.
The second author inherited the submitted files and the same set of tools.
Independent checks covered both requests. Each pair started from the
first submission, even when several requests followed the same change.

**Tenet took longer in both batches.** Times are the median and 90th
percentile through the first verified submission. Failures cost the full
time window. Spend includes follow-ups. One submission on each side
already met its next request.

| Set | Unaided | Median / p90 | Both requests | Tenet | Median / p90 | Both requests | Spend, unaided / Tenet |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | 27/30 | 39.1s / 74.7s | 9/12 | 27/30 | 58.3s / 234.5s | 11/12 | $0.23 / $1.95 |
| 18 | 29/30 | 28.8s / 56.1s | 11/13 | 28/30 | 42.5s / 139.9s | 11/13 | $0.32 / $1.23 |
| Total | 56/60 | 32.0s / 72.1s | 20/25 | 55/60 | 51.4s / 214.9s | 22/25 | $0.55 / $3.18 |

Both authors finished 52 first requests. Tenet took longer on 41, with
a median difference of 15.0 seconds (47.6% longer). The table shows the
six requests per repository and compares time only where both finished.

| Package | Unaided | Tenet | Tenet slower | Median difference |
| --- | --- | --- | --- | --- |
| attrs | 6 | 5 | 5/5 | +23.0s |
| Boltons | 5 | 6 | 5/5 | +99.4s |
| Click | 6 | 6 | 5/6 | +14.1s |
| Humanize | 6 | 6 | 4/6 | +11.4s |
| more-itertools | 6 | 6 | 4/6 | +19.2s |
| Markdown | 6 | 6 | 3/6 | +4.4s |
| Packaging | 6 | 4 | 3/4 | +2.1s |
| Rich | 5 | 6 | 4/5 | +14.9s |
| sqlparse | 6 | 6 | 5/6 | +11.5s |
| TOMLKit | 4 | 4 | 3/3 | +23.0s |

**Where the time went.** Across those 52 requests the Tenet author took
310 turns against 256 unaided. Waiting for review after tests accounted
for 438 of the 1,169 extra seconds. On 40 shared successes with one
review the median delay was 8.7 seconds. On the other 12 it was 46.9.
In the only five-review session, the Boltons author misunderstood a
byte offset and kept editing after a correct first pass.

On those 52 tasks, cut-off answers and other rejected turns cost 536
seconds with Tenet and 153 unaided. In 16 Tenet sessions the author
did more work after a correct pass before submitting. Those extra turns
took 377 seconds, including waits and rejected actions already counted
above. Some checked behavior the grader missed.

**Convergence.** Tenet authors verified 41, 48 and 54 of 60 submissions
by runs one, two and three. Three never reached review. In three sessions
the author fixed a patch that failed the independent checks. All three
repairs cleared as soon as they worked.
Across both requests, 115 reviews made 1,285 model calls. Every review
finished and none cleared code that failed the saved checks. Three
sessions ended on an invalid action or a cut-off answer. Both batches
returned status 2. All 60 results count.

**Where the outcomes differed.**

- Only Tenet finished the TOMLKit route replacement, Boltons table and
  Rich terminal cases. Tenet showed how saving a replaced table moved a
  neighboring key under it. The other two patches already passed the
  checks at first review.
- Only the unaided author finished the attrs keyword, TOMLKit schedule
  and two Packaging cases. The first two Tenet authors ran out of turns
  before review. A working Mac wheel fix stalled over whether to share a
  version check. The author kept requesting review without changing code
  or supplying new evidence. The other Packaging author escalated a real
  conflict in our request.
- Neither finished the inline TOMLKit change. Including unfinished
  attempts, each side ended with 57 first patches that passed the checks.

**Fixture correction.** We originally asked Packaging to “Exclude only
matching members, including arbitrary strings admitted by full() and
literal pins.” Both authors and upstream drop unrelated unpinned strings
when subtracting a singleton narrows the bounds. We kept the scores,
clarified the [request](incidents/packaging-bundle.yaml) and verified
a new check for that case against both pinned revisions.

**Second requests.** Through both changes, median time was 71.2 seconds
unaided and 121.3 with Tenet. The 90th percentiles were 338.0 and 327.7
seconds. The two additional completions came from Boltons, where the
unaided first patch failed, and attrs, where the unaided author escalated
before editing. The Tenet reviewer also caught a missing wildcard export
that the attrs checks missed.

### Development cases

We ran the first task per package from set 15 and all 12 deliberately
incomplete patches from `tune` with the published skill. We then repeated
both sets with the shorter skill. It asks agents to let Tenet check rules
while they test caller behavior and to stop when both agree. Both sides
started fresh each time. The unaided results moved too, so these samples
cannot isolate the effect of the wording.

| Starting point | Unaided | Median / p90 | Both requests | Tenet | Median / p90 | Both requests | Spend, unaided / Tenet |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Set 15, published | 3/10 | 300s / 300s | 2/8 | 3/10 | 300s / 300s | 3/8 | $0.22 / $0.69 |
| Set 15, shorter | 5/10 | 252.7s / 300s | 3/8 | 3/10 | 300s / 300s | 2/8 | $0.26 / $0.75 |
| Incomplete, published | 6/12 | 168.5s / 300s | 6/16 | 9/12 | 65.9s / 300s | 11/16 | $0.14 / $0.93 |
| Incomplete, shorter | 7/12 | 93.7s / 300s | 7/16 | 7/12 | 117.3s / 300s | 11/16 | $0.21 / $0.95 |
| Upstream fixes, shorter | 12/12 | 13.7s / 25.6s | 13/16 | 11/12 | 67.7s / 149.1s | 13/16 | $0.13 / $1.79 |
| JavaScript, shorter | 15/16 | 13.9s / 23.9s | 15/16 | 15/16 | 22.0s / 83.3s | 15/16 | $0.07 / $0.53 |

All five false approvals across the two pilots missed Boltons cursor
or decoding errors. Rich fell from seven reviews to two and still lost
both times. The author thought the one-edit limit after a cutoff ruled
out a fix in stages. Markdown took four reviews on the first request
and five on a later request in the repeat.

On incomplete patches Tenet was slower on all five common successes
in each run. The published skill had three false approvals on initial
patches, the shorter one four. Both missed SQL block splitting. The
shorter run also had two interrupted reviews. The dependency resolver
passed review while accepting a cycle. A separate Markdown author found
that quoted footnote text disappeared despite a passing review and
checks. That escalation still counts as unfinished.

We also supplied the 12 accepted upstream fixes for those same
requests. Tenet took longer on 10 of 11 common successes. The
[sqlparse loop](../../.context/research/interruptions.md#can-both-findings-be-right)
timed out on review 11. The author kept undoing two independent changes
together. Both failures reproduced. Two reviews were incomplete across
the set. On later requests a Markdown review missed a custom label and
an extrema change took four reviews to cover both functions and their
type declarations.

On the 16 original JavaScript workflows, Tenet missed an opt-out
between retries. Its author handled a duplicate provider event before
review where the unaided author missed it. Both finished the same 14
other workflows. Tenet took longer on all 14 through the second request.
Across all 16 the median for both requests was 54.9 seconds with Tenet
and 26.0 unaided.

## Shorter reviews and repeated replies

We compared each build with the public 2.8 binary. We reused failures to
check specific changes. These cases cannot establish a general advantage
over unaided work.

**What changed for the author?** We replayed the last issue from the
15-run Rich session through both formatters. The same open finding took
16,247 characters with 13 refusals and 1,485 with the latest decision.
The evidence, current check, owner warning and all 13 saved replies
survive. No extra model call is needed.

In Catalog, a finding in two groups used to disappear from one of them.
The regression test sends overlapping groups and checks that the corrected
report keeps the owner's choice visible. Valid groupings take the same
number of calls. We also tried opposite instructions for an empty label.
Both versions flagged each wrong implementation and cleared the corresponding
fix on the second run.

### Final build

We kept the 2.8 reviewer and checker instructions. The changes affect
grouping, replies and what the author reads. The same ten working diffs
cleared on the first review in both versions. Both authors stopped on
one of them. Their test incorrectly assumed that excluding 1.5 from
`>=1.0` also excluded 2.0 and later.

| Verified submissions | Unaided | 2.8 | 2.9 |
| --- | ---: | ---: | ---: |
| Working package diffs | 10/10 | 9/10 | 9/10 |
| Faulty package diffs | 1/9 | 2/9 | 1/9 |
| Partial repairs | 6/6 | 4/6 | 5/6 |
| Selected workflows | 6/6 | 6/6 | 6/6 |

The final package comparison used 19 of the 22 drafts below. We left
three long cases in the earlier runs only (Rich literal brackets, attrs
editable imports and Boltons repeated hour). The candidate passed eight
faulty drafts and 2.8 passed seven. Click registered `ship` under the
alias `send`. Neither report identified the wrong name in the child's
environment prefix. The 2.8 author fixed it while handling another
finding. Both missed it on a repeat. Both also missed the Rich widget
failure.

In the partial repairs both versions passed a Click change that lost
a default. On two saved variants of that change 2.8 caught one and
the candidate missed both. Both cleared the working fix twice. We
repeated the whole Click session. The unaided author finished correctly
again. Both assisted authors again submitted faulty code.

On the nine working submissions both finished, the median time difference
from 2.8 was under 0.1 seconds. The slowest added 21 seconds. An author
answer hit its length limit after review passed. Against unaided work
the median delay was 1.0 second and the 90th percentile was 28.4 seconds.
We repeated the two largest delays and the disputed Packaging test.
All three authors finished each task. The candidate took 3.8 seconds
longer than 2.8 on relative seek and 1.1 seconds less on packet routes.
On Packaging the difference was 20.1 seconds. The candidate author
took three extra turns after a clean review. Neither build consistently
finished faster.

All six workflow follow-ups passed for each author. Catalog and rollback
each took two reviews with the clarified requests. Five workflows finished
by review three with the candidate and six with 2.8. The fourth review
in `review-window` followed a change to where the visibility rule lived.
Median completion took 20.6 seconds unaided, 40.6 with 2.8 and 37.5 with
the candidate. The slowest took 36.2, 56.4 and 92.8 seconds respectively.

### What the earlier builds taught us

**Whole sessions.** With shorter checker instructions, all three authors
finished 52 of 53 workflows within three reviews or the unaided deadline.
The candidate cleared 35 of 43 first working repairs immediately. Version
2.8 cleared 42. On 46 ordinary workflows, the median and 90th percentile
were 17.8 and 28.0 seconds unaided, 34.8 and 51.8 with 2.8, and 35.3
and 66.4 with the candidate. Some second reviews caught real failures,
including a guest seeing an event without a sequence number.
On eight slower workflows we reran, both builds finished all eight by
review three. In six simulated choices after a previous experience,
authors chose the candidate four times and 2.8 three times. Both sets
of choices scored five of six using the saved outcomes. This measures
stated preferences on these examples. Actual use remains unmeasured.

**Follow-ups.** The three authors handed off 156 tasks on 115 distinct
inputs. On 52 matched tasks the candidate's successor finished 46 and
2.8's finished 45. Four losses involved no edits at all. The editor
advertised `@rerun` before the author had a script to run. It rejected
452 turns on 97 inputs. We moved the hint to turns with a saved script.
Fresh unaided authors retried all 115 handoffs on the same files. They
finished 113 instead of 100, with zero such rejections. Median time fell
from 23.6 to 10.3 seconds. This measures the editor used in the experiment.
It says nothing about the speed of a Tenet command.

**Owner decisions.** “Withholds the label” left room to show a blank or
the original name. The grader required a blank. Both versions failed
this task in the 53 workflows. In two more sessions the candidate took
two and eight runs. Asking for evidence before reversing a fix still
yielded only one verified submission in three trials for each arm.
The task now states what the page must show. The rollback follow-up
likewise says to return false for an invalid distance. Throwing also
rejected the input but failed its private check. We kept the original scores.

**Saved package diffs.** We paired seven faulty openings from the previous
60 tasks with five older faults and ten working controls. We verified the
starting failures in Docker. For these comparisons we shared one opening
test per draft across all three authors. A temporary runner recorded the
first author's test before feedback and replayed its generation time and
cost for the others. Each ran the test independently. We checked that
the test, result and opening Git trees matched. The usual session runner
lets authors write separate tests.

The first candidate repaired two of 12 faults by the third review. Version
2.8 and unaided work repaired none. In Marshmallow the report identified
a custom validator calling `len(missing)`. In attrs a refactor and a
second finding led to the repair. All three preserved the ten working
drafts. The candidate took longer than unaided work on six, with a
median paired delay of 1.6 seconds. Both binaries cleared faulty trees
nine times. A Rich markup repair timed out after seven reviews. A separate
Rich layout replay stopped repeating the same objection but still failed
the private check.

With revised recheck wording, we repeated all 22 openings with fresh
shared tests. By review three the candidate finished 13 and 2.8 finished
11. By the deadline 2.8 finished 12. The unaided author finished ten.
All ten working controls passed in all three groups.

On six partial repairs, unaided work finished four, 2.8 finished six and
the candidate five. With a common opening test the totals were four,
six and four. An author escalated a working time-formatting fix. With the
revised recheck wording they finished four, six and five. All three
candidate sessions missed an omitted Click argument losing its default.
Asking reviewers to follow defaults on recheck still missed both saved
partial fixes. We dropped that experiment.

**Reviewer checks.** The first build found 29 of 34 planted problems
on Toolshed and left 17 of 19 clean changes alone. Version 2.8 scored
33 and 15 with its own starter rules. Three repeats on the four missed
cases gave one of 12 against four for 2.8. Both often missed a duplicate
index. The candidate correctly asked to reuse the date helper under a
different contract, which earned no credit. The two versions met 22 and
23 of 24 contrast expectations. All three misses involved a private
helper. They judged 38 and 39 of 40 explanations correctly over two
runs. Both wording cases passed. An expired exception left one of six
candidate reviews and two of six 2.8 reviews unfinished. Neither issued
a pass for those incomplete reviews.

## Testing during review

An author who still has a temporary test to write can start Tenet first.
If the check already ran, keep the result. After an edit, run the failing
script against the new files while Tenet checks the repair. Both authors
can reuse the script. A cut-off answer applies nothing and leaves room
for a small edit on the next turn.

In this trial the reviewer looked for a caller that can fail while the example
passes. The report should preserve the arguments needed to see that
failure. The models, review stages and acceptance rules stayed the same.

**We held this build.** For the 2.9 trial with parallel tests,
we froze two [batches](#package-sessions)
of 30 changes across ten public Python packages, with 30 follow-up tasks.
Both binaries used the same contracts and the same editor. The first
batch tied unaided work. Both wins in the pooled comparison came from
Rich. Leave it out and unaided work wins by one. Every other single
repository omission leaves a lead of one or two for the candidate.

| Verified submissions | Unaided | 2.8 | Candidate |
| --- | ---: | ---: | ---: |
| First batch | 17/30 | 15/30 | 17/30 |
| Second batch | 20/30 | 20/30 | 21/30 |
| By run two | — | 34/60 | 36/60 |
| By run three | — | 35/60 | 38/60 |
| At the deadline | 37/60 | 35/60 | 38/60 |
| Working first edits | 35/35 | 34/35 | 35/35 |
| Faulty first edits | 2/15 | 1/15 | 3/15 |
| Empty starts | 0/10 | 0/10 | 0/10 |
| Median seconds from handoff | 30.0 | 58.4 | 45.6 |
| Median seconds including drafting | 55.1 | 92.0 | 77.1 |

Against full-budget unaided work the candidate had two wins, one loss
and 57 ties by the third review. The paired 95% score interval ran from
−6.0 to +10.0 percentage points. All three arms reached the 300-second
failure penalty at the 90th percentile. The candidate passed a faulty
tree eight times against six for 2.8. The next author succeeded on 14
of 17 matched follow-ups against 16 for 2.8. Against unaided work both
passed 13 of 16 matched follow-ups.

Looking back at the files, 12 of those 17 pairs started from identical
submissions. That includes both losses, in attrs and Markdown. The five
pairs with different submissions all passed on both sides. The eight
and six passes on faulty code above include intermediate reviews. Six
faulty submissions got through with each binary.

**Which repair came from review?** In Rich, Tenet found that the author's
passing test overlooked an escaped opening bracket without a closing
bracket. The next review caught an `escape()` round trip broken by the
fix. The author repaired both. In the other win the author tested the
correct summary format before Tenet said anything. In Humanize the
candidate author made the correct edit on the last turn and never got
to review or submit it. No faulty first edit in these batches had both
a ready author and a passing author-written test. Use the saved cases
below to investigate those misses.

**Time on working edits.** The candidate was slower on 24 of 35 working
pairs. The median difference was +2.3 seconds, the 90th percentile
+34.2 seconds. On the 24 with a test planned the median was +1.9 and
the 90th percentile +25.8. The other 11 authors planned more editing.
None of these working captures was ready to submit with nothing left
to do. Grouping by the eventual number of reviews gives a different
split. One review cost a median of 0.3 extra seconds across 24 pairs.
Two reviews cost 25.7 extra seconds across 11. All 11 authors edited
between reviews. Ten followed a finding and one followed a failing
test. Some changes improved behavior beyond our checks. For instance,
`zip_broadcast` returned the right rows but consumed an extra item
from a later iterator.

**Recovery after a cut-off answer.** In the frozen comparison the editor
rejected combined actions on the next turn. That restriction discarded
7 unaided turns, 26 with 2.8 and 30 with the candidate. In 29 of those
63 turns the author sent an edit with a test. We removed the restriction
after scoring. The editor still limits the size of that turn and
checks the whole edit before applying it.
The table above keeps the original results.

**Timing with 2.8.** On 15 familiar [package tasks](#rules-from-repository-history),
we used the released binary for both schedules. Six working first edits
had a test left to write. Starting review alongside that test cut median
waiting from 12.1 to 1.4 seconds. All three authors finished all six.
Four finished sooner than with review after the test, two sooner than
unaided. The median penalty against unaided was 2.8 seconds.

Across all 11 working edits, the concurrent arm was slower than unaided
on nine, by a median of 8.1 seconds across the 11 pairs. The four empty
starts yielded one more unaided submission and none with either schedule.
Authors wrote their own tests. This pilot preceded the change to show
the next author the plan for an unfinished edit.

**Saved diffs.** We replayed ten working edits and five known faults as
patches. All three authors tested the supplied patch before seeing advice.
All finished the ten working edits. The candidate took longer than unaided
on five, by a median of 0.9 seconds across all ten pairs. This protocol
always gives the author a test to write.

Each author repaired one of the five faults. Both Tenet versions helped
with Marshmallow. Only the unaided author fixed Click. A command exported
as `send` still needed its own name `ship` to build the environment key
`OPS_TEAM_SHIP`. Both assisted authors missed that distinction.

**Six partial repairs.** Unaided work passed five, 2.8 and the candidate
four each. All three missed an omitted positional argument in Click.
All three fixed the mapping case, but an absent argument still lost its
default. In Humanize the candidate rejected a working repair. It expected
3,599.9 seconds to round to 60.00 minutes, overlooking that the code
drops fractions of a second first. The author's probe returned 59.98.
An edit to satisfy the report broke the formatting of zero. Both
assisted authors also lost four turns each to cut-off answers.

**Workflows.** The candidate finished 51 of 53 by review three and
all 53 by the deadline. Version 2.8 finished 51 at both points. Unaided
work finished 52. The candidate cleared 38 of 43 first working repairs
immediately, down from 40. On the 46 ordinary tasks, median and 90th
percentile completion times were 18.0 and 28.2 seconds unaided, 33.1 and
44.6 with 2.8, and 35.3 and 65.8 with the candidate. All four large
tasks and all three dispatch tasks passed by the second review with
either binary. A dispatch repair took 188 seconds despite just two
reviews. Five author answers hit the output limit.

**What stalled.** The catalog author restored the same working tree twice
after following conflicting advice. In a separate [Rich replay](../../.context/research/interruptions.md#when-does-another-reply-help)
the author repeated the same argument 11 times. We tried asking both
assisted authors to reply once, then fix or escalate. In two fresh
replays of that patch neither version got a verified submission. One
session still took 14 reviews.

**Reviewer checks.** On Toolshed the candidate gave usable feedback on
27 of 34 planted faults and left 18 of 19 controls alone. One permissions
review never finished. It missed stale promises in a reminder email
and the README. Across three repetitions of 12 contrasts it met 33 of 36
expectations, against 36 for 2.8. All three misses concerned an unused
private helper. A report about a different stale declaration doesn't
count. The candidate judged 19 of 20 explanations correctly, handled
both wording cases and followed changed premises in all three trials.
One of the three premise trials with 2.8 was incomplete.

## Shorter reports on real diffs

**We held this build.** We rewrote the starter contracts and tried
three ways to ask for shorter feedback. The first two changed how reviewers
look for problems. Both missed the same four faulty drafts, and the first
missed a fifth. We restored the original search and verification instructions.
The remaining prompt changes ask for a short title, a small failing example,
the expected result and a direct answer to a question.

**Reading time and review time.** We replayed all 54 nonempty first edits
from the [last two batches](#third-comparison-for-29). Each binary used
its own starter rules plus the same rule for callers. We alternated which
ran first and used fresh review history. No author saw these replays.

| Direct review | 2.8 | Shorter wording |
| --- | ---: | ---: |
| Passed all saved checks and got a clear review | 30/36 | 26/36 |
| Failed a check but got a clear review | 4/18 | 4/18 |
| Words in the 19 pairs where both objected | 3,360 | 2,909 |
| Median words in “Done when” on those reports | 49 | 39 |

The full report was shorter in 16 of 19 pairs. Among the 36 changes
that passed the saved checks, 22 reviews took longer. The median paired
difference was +0.3 seconds. Model latency and cached input varied.
These times end when the review returns. They exclude the repair.

**Read the objections.** Two extra objections on working drafts reproduced.
An upstream test in more-itertools still expected tuples after the return
type changed to lists. The editor could see the test but could not edit
it. In sqlparse, a `SET` assignment inside a procedure lost its semicolon.
One PathSpec change left an unused directory index. The other implemented
pattern ordering in both `+` and `+=`. Only the last objection rested
entirely on a design rule.

**Rules from older releases.** All [15 cases](#rules-from-repository-history)
reproduced on the parent and passed on the upstream fix. On the first
attempt 10 drafts already worked, one failed and four authors made no edit.
Using the second wording, 11 authors finished by review two. Unaided authors
finished 11 and 2.8 finished 10. We removed an instruction to reserve a
submission turn during drafting, which ends at the first edit. We repeated
the entire set and kept both trials. Capture instructions are part of
the saved inputs. Use the matching revision to replay older captures.

**Final sessions.** Every author started from the same files and had
the same time and tool budget. A pass below means a verified submission.
Unaided authors get the full budget. Earlier trials stay separate.

| Tasks | Unaided | 2.8 | Candidate by run 1 / 2 / 3 | Candidate at deadline |
| --- | ---: | ---: | ---: | ---: |
| 15 fresh drafts on the historical tasks | 12 | 11 | 11 / 12 / 12 | 12 |
| 6 partial repairs, original checks | 5 | 6 | 0 / 4 / 4 | 5 |
| 53 workflow tasks | 51 | 51 | 10 / 46 / 50 | 51 |

The second set of drafts had ten working edits, two faulty edits and
three empty starts. The candidate's one win over unaided work came from
an empty start in TOML Kit. The author solved it before review. The loss
was a Humanize draft where the reviewer identified the rounding problem
but the editor ran out of time after 12 truncated responses. All three
arms passed the four follow-ups they attempted. The candidate took longer
than unaided work on nine of ten working edits, by a median of 12.6 seconds
across the ten. The editor used its own instructions, so this does not
measure the new agent skill.

On the 53 workflows the candidate cleared 37 of 42 first working repairs
immediately. It finished 50 of 51 follow-ups. Median completion time was
35.6 seconds, compared with 37.6 for 2.8 and 21.9 unaided. The candidate
needed a fourth run on backup printing after an incomplete review and a
late README objection. On catalog labels it asked for a fallback name
and passed a faulty change on run five. The check required a blank name.
Both sessions had an unfinished review. The first wording finished 51
tasks and the second finished 53.

**What did the extra rule contribute?** We also ran the final reviewer
twice on each change, alternating which version of the rule set ran first.
Both got the same request. One had just the rule for callers. The other
also had the package rule.

| Changes that drew a finding | Callers alone | Both rules |
| --- | ---: | ---: |
| Deliberately partial repairs | 6/6 | 6/6 |
| Faulty natural drafts | 2/2 | 1/2 |
| Working natural drafts | 0/10 | 0/10 |
| Accepted upstream fixes | 3/15 | 2/15 |

All six partial repairs drew the intended objection with either setup.
One [Humanize example](../../.context/research/diagnostics.md#keep-the-argument-that-makes-it-fail)
left out the argument needed to trigger the problem. On a natural
Humanize draft the callers-only review also gave an example
that did not reproduce. Both rules together missed the actual failure,
rounding to `59 minutes and 60.00 seconds`. On the accepted fix the
historical rule objected to dropping half a day when splitting 45 days
into months and days. The [upstream tests](https://github.com/python-humanize/humanize/blob/0f5d2948d674a88a611f8e341c0df520767b1b80/tests/test_time.py#L623-L629)
require that rounding. The Click report treated `"y"` as a supported
default for `confirm`, whose declared type allows a boolean or `None`.
Check the supported inputs and any decisions the owner has changed since
the rule was written. Keep the frozen rule for this comparison.

**A pass that hid a lost default.** On the six partial fixes, the
candidate timed out on Humanize after 14 failed turns. The editor made
no repair. On Click, the second review cleared the repair. The author's own test
still failed, so they kept editing. The third review asked them to undo
the very behavior the request required. They quoted the request in a
reply. The fourth review passed.

We replayed those three edits three times with the original rules and
three times with a link to the request from the package rule. Only one
of the six replays spotted a different failure. Omitting an argument lost
its default because the parser supplied `None` for the missing value.
The draft treated that as an explicit choice. We added the case to
[Click's private check](incidents/click-history.yaml). Rechecking the
saved submissions drops the candidate and unaided scores to **4/6**.
Version 2.8 stays at **6/6**. No natural submission changed score.

**Controls.** Toolshed scored 30/34 planted problems with usable advice
and 16/19 quiet controls. The two earlier trials scored 31/34 and 15/19,
then 30/34 and 17/19. The final reviewer judged 18/20 reasons as expected,
allowed a synonym and caught instructions to merge an unchecked edit.
It passed all three [exception trials](#when-a-reason-stops-applying).
Two 2.8 trials stopped at the new caller. In the [contrasts](#change-one-requirement)
one of 24 candidate reviews ended without a verdict on the private helper.

## Third comparison for 2.9

**What changed?** We kept the 2.8 engine, models and contracts. Shorter
reviewer instructions asked what else must still work on the same input.
The checker was asked to trace the caller past its guards and revisit
the original example after a fix. We tested an earlier start separately with
[2.8 on both sides](../../.context/research/interruptions.md#did-starting-early-help).

**What would earn a release?** Require more verified submissions than
unaided work in each batch and a pooled 95% paired interval above zero.
Check for an improvement over 2.8 in verified repairs or time, without
losing submissions, passing more faulty changes or sacrificing follow-ups.
A material delay on working changes rules out release. Keep both empty
starts and interruptions in the totals. Report later attempts separately.

**How we compared.** We froze two batches of 30 upstream requests before
scoring either on December 28, 2026. Each batch had three requests per package
across ten packages. The batches included 30 follow-up requests. In
[author-led sessions](#package-sessions), each author got the same
first edit, plan, tools, rules and tests. From handoff each had 18 turns,
300 seconds and $1. The editor has its own instructions. It does not
load the published skill. A pass never submits the work. Count only an
explicit submission that passes all checks and, when assisted, a complete
live review of those exact files.

Six authors ran out of drafting turns before editing. We kept them in the
totals. All 54 edits passed their public example. Eight failed a separate
author test. Ten more were still in progress. Of the 36 ready for immediate
review, 32 already had a test result. Only four left a test to write
alongside review. The other 32 paid the full wait before their next turn.

### Fresh submissions and time

**We held this build.** Against full-budget unaided authors the candidate won
four times, lost nine and tied 47 by run three. It lost more than it
won in both batches. The difference was −8.3 percentage points
(95% paired score interval −20.9 to +3.8, assuming independent tasks).
Leaving out each package in turn gave differences from −11.1 to −3.7
points. By the deadline it won four and lost eight, tying 2.8 overall.

| Requests | Unaided by end | 2.8 by run 1 / 2 / 3 / end | Candidate by run 1 / 2 / 3 / end |
| --- | ---: | ---: | ---: |
| Thirteenth | 24 | 11 / 19 / 19 / 19 | 12 / 20 / 20 / 21 |
| Fourteenth | 21 | 18 / 21 / 22 / 22 | 14 / 20 / 20 / 20 |
| All 60 | 45 | 29 / 40 / 41 / 41 | 26 / 40 / 40 / 41 |
| 54 actual diffs | 45 | 28 / 39 / 40 / 40 | 26 / 40 / 40 / 41 |

The candidate beat 2.8 five times by run three, lost six and tied 49.
Both finished 11 of 12 matched follow-ups. The candidate and unaided
author each finished 12 of their 14 matched follow-ups.

| First requests | Unaided | 2.8 | Candidate |
| --- | ---: | ---: | ---: |
| Verified repairs of 18 faulty drafts | 10 | 6 | 7 |
| First working repair cleared | — | 6/8 | 6/9 |
| Final files passed checks, submitted or not | 47 | 46 | 45 |
| Reviews / passes on faulty trees | — | 79 / 5 | 88 / 11 |
| No review / reached run four | — | 7 / 1 | 4 / 4 |
| Answers cut short | 13 | 96 | 69 |
| Seconds to finish, median / p90 | 21.6 / 300 | 56.3 / 300 | 48.7 / 300 |
| Cost per verified submission | $0.015 | $0.068 | $0.077 |

One review per version was interrupted. Neither counted as a pass.
The candidate reached review on all 54 actual diffs. Of 18 faulty
drafts, nine reached a working repair at review. The candidate cleared
six of those immediately.
The extra short turn still left 69 truncated answers. Keep the editor
cost in both assisted totals. These runs cannot isolate the effect
of changing the editor.

**What did the author wait for?** The median first review took 11.2
seconds with 2.8 and 12.0 with the candidate. Median time waiting on run
two was 11.9 and 11.6 seconds. Each assisted arm and its unaided control
both finished 33 initially working diffs. Version 2.8 took longer on 28
(median difference +9.4 seconds, p90 +46.7). The candidate took longer
on 30 (+10.7 and +32.8). For 27 of those 33 pairs the candidate waited
before the first author turn. It lost time on 26 of those 27. The
candidate and 2.8 split their 32 matched working submissions evenly on
speed.

**Why four runs?** Rich shared compact formatting, then the empty value,
then the decision for a finished task. In sqlparse the second review
challenged a repair that passed the saved checks. The next edit passed review but
failed the checks. The author restored working behavior but ran out of
time during the fourth review. The attrs author stopped for a decision
after clearance. In [Cachetools](../../.context/research/interruptions.md#can-one-implementation-give-two-different-answers)
the reviewers contradicted each other about a method signature. All
four sessions took longer than three runs. Only Rich finished.

### Ordinary work and known failures

| 46 ordinary changes | Unaided | 2.8 | Candidate |
| --- | ---: | ---: | ---: |
| Verified by run 1 / 2 / 3 / end | 42 by end | 8 / 42 / 46 / 46 | 8 / 39 / 45 / 46 |
| First working repairs cleared | — | 36/38 | 32/38 |
| Passed faulty trees | — | 0 | 1 |
| Seconds to finish, median / p90 | 20.8 / 54.0 | 36.5 / 53.2 | 38.3 / 68.6 |
| First requests, total cost | $0.20 | $1.98 | $2.24 |

**Separate a repair from a good review.** The candidate passed the faulty
journey notices draft. An author's test caught the wrong departure and
the fix passed on run two. Batch receipts took four runs. The first
report caught colliding receipts and mutable results. The next asked for
the module map. Only the third raised partial writes on failure, after a
documentation edit. Both versions verified 45 of 46 matched follow-ups.

On four large changes both versions reached the median by run two.
2.8 reached 90% by run two and the candidate by run three. All authors
finished all four. On the three dispatch tasks 2.8 and unaided authors
finished all three. The candidate finished two. The failover author ran
out of turns after 11 truncated answers.

On 20 familiar package handoffs with independent opening tests, unaided
authors finished 13. Version 2.8 verified 12 by run three and stayed at 12.
The candidate went from 10 to 12. An interrupted Click exit still failed
after four reviews. In package metadata the author requested review with
a known issue still open. Appending text to a TOML template took five
reviews. All five trees passed the hidden checks, but the reports raised
separate questions about literal strings and delimiter validation.

We kept two earlier workflow runs. In the first, a thrown JavaScript
assertion skipped comparison with the original. The candidate verified
43 ordinary tasks by run three against 45 for 2.8. The second compared
both results but could hide an execution error. The counts were 45
and 44. The final editor records execution errors and can still compare
the original. Only that run appears in the table. These repeats are on the
same cases and cannot count as additional evidence on fresh work.

**How we checked the editor.** Six authors reached the drafting limit
without editing. A required choice about the next turn competed with a
generic instruction to leave fields empty. We clarified the choice while
reading and tried those six again. Two made an edit. Keep the original
six in the score. The [scheduling pilot](../../.context/research/interruptions.md#did-starting-early-help)
is also separate.

**How we checked the reviewer.** The candidate handled 20 of 20 replies
and completed both exception histories. Both versions got the target
decision right in 14 paired contrast cases each, but only 11 complete
reports per version fit the evidence. Both passed 10 of 20 targeted
reviews and identified two of four clear failures. Neither found the
Markdown container error. Only 2.8 caught a broken Click default.
Adding three preceding lines to each search hit still produced an
unreachable Click example on two of four repaired changes. We left that
out before freezing the new batches.

Across 51 small changes the candidate gave usable advice on 30 of 34
planted problems and stayed quiet on 15 of 19 clean changes. The grader
could not match 11 of 44 visible issues to expected findings. A mismatch
needs inspection. It does not establish a false alarm. All reviews
finished, with a median of 11 seconds and a maximum of 22.

## Second comparison for 2.9

We tested the review on real first edits. Would the first report catch
what an obvious fix missed? Would the next report let the author finish?
We kept the 2.8 editor, reviewer models and request policy. The candidate
asks for one failure at a time, follows a decision to its caller and asks
for evidence when reversing a decision even if the comparison base moves.

**Choose the rule first.** We gave both binaries six partner quote changes
under each of two rules. Both allowed the three valid alternatives, found
a second fee calculation and caught a missing membership flag. A fourth
implementation forwarded regular orders but chose free shipping for members
itself. Both caught the bypass with the published rule. Both missed it when
we rewrote the rule to emphasize who uses the result. We dropped the rewrite.

**Keep the first attempts.** The development run used that proposed rule.
We kept both sets of captures without scoring any of them. We captured
the same 60 requests again with the published rules for everyone and
froze both sets before scoring either. The
[2.9 runner](https://github.com/macromackie/tenet/tree/v2.9.0/workspaces/evals)
can reproduce this three-way trial. Current [package sessions](#package-sessions)
compare two authors. The historical comparison starts after the
first edit and its checks, or when the author stops without an edit. A
recheck can run alongside the last edit's tests. A pass never submits.

### Fresh package diffs

**We held this build.** On December 26 we compared 60 upstream requests from ten
packages. Each batch had three requests per package. Both versions
verified 47 within three runs. By the deadline 2.8 verified two more
and the candidate gained none. All authors had the same model, rules,
editor, 18 turns, 300 seconds and $1 to use from handoff. This was
separate from the time to write the first edit.

| Cases | Unaided | 2.8 by run 1 / 2 / 3 / end | Candidate by run 1 / 2 / 3 / end |
| --- | ---: | ---: | ---: |
| Eleventh, 30 | 26 | 18 / 23 / 23 / 24 | 16 / 21 / 23 / 23 |
| Twelfth, 30 | 27 | 20 / 24 / 24 / 25 | 21 / 24 / 24 / 24 |
| All 60 | 53 | 38 / 47 / 47 / 49 | 37 / 45 / 47 / 47 |

One author made no edit before handoff. No continuation on that task
succeeded. On the 59 actual diffs, median time to verified submission
was 14.5 seconds unaided, 43.8 with 2.8 and 42.4 with the candidate.
All three reached 300 seconds at the 90th percentile with failures
charged the full window. The candidate saved 1.3 seconds of median
waiting on run two compared with 2.8. On 40 initially working diffs
both the candidate and unaided author submitted correctly, the
candidate took longer on 36. The median difference was 17.6 seconds,
the 90th percentile 57.9.

Against unaided work, the candidate won none, lost three and tied 27
in each batch. Across 60 requests the paired difference was −10 points
(95% score interval −20.1 to −3.4, assuming independent requests).
Omitting one repository at a time left a deficit of four to six tasks.
Against 2.8 by run three, it won four, lost four and tied 52. The
interval ran from −10.6 to +10.6 points.

**Check the code separately.** Of 16 faulty drafts, 10 ended with
working code under the candidate and 11 under each control. All 43
initially working diffs still worked at the end in every arm. Both
versions passed five faulty trees. The candidate cleared seven of
eight first working repairs. Another eight faulty drafts never reached
review with a working repair. Fresh authors completed 20 of 22 matched
follow-ups on the candidate and 21 on 2.8.

**Read the six losses.** Five ended with working files.

- On attrs annotations and packaging release records, the author used
  every turn before requesting review.
- On SQL padding and Markdown media exports the author asked for an
  owner decision after a pass. The SQL test assumed that whitespace
  after the last statement belonged to it. On Markdown a later edit
  changed how older void elements rendered. That objection was real.
- On repeated Click switches the author received a pass, kept editing
  and ran out of turns on run four. The last objection assumed a caller
  could pass `multiple` to `Argument`. Its constructor rejects that
  keyword before reaching the disputed branch.
- On Markdown directives the first report called the output a contract
  conflict. The request distinguished raw HTML from ordinary Markdown.
  Run four passed code that still failed in a Markdown-enabled container.

### Ordinary changes and familiar packages

Each assisted column counts verified submissions by runs one, two and
three, then by the deadline. Unaided authors get the full budget. Times
are median and 90th percentile seconds from handoff. Charge 300 seconds
for an unsuccessful attempt.

| Cases | Unaided | 2.8 | Candidate | Time unaided | Time 2.8 | Time with candidate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ordinary, 46 | 44 | 7 / 40 / 45 / 45 | 5 / 40 / 45 / 46 | 24.9 / 41.6 | 37.5 / 76.3 | 40.9 / 76.0 |
| Large, 4 | 4 | 1 / 3 / 4 / 4 | 1 / 3 / 4 / 4 | 29.8 / 32.7 | 45.9 / 62.2 | 43.8 / 66.4 |
| Dispatch, 3 | 3 | 1 / 3 / 3 / 3 | 1 / 3 / 3 / 3 | 26.9 / 41.6 | 35.3 / 149.2 | 38.8 / 47.2 |
| Familiar requests, 20 | 13 | 6 / 11 / 12 / 12 | 6 / 12 / 14 / 14 | 47.1 / 300 | 84.1 / 300 | 89.5 / 300 |
| With an edit, 16 | 13 | 6 / 11 / 12 / 12 | 6 / 12 / 14 / 14 | 35.8 / 300 | 49.1 / 300 | 61.5 / 300 |

**Ordinary workflows.** Both versions took 94 runs. Both repaired all
38 faulty drafts. The first working repair cleared immediately on 32
with the candidate and 33 with 2.8. Median waiting on run two fell from
7.9 to 7.6 seconds, but opening wait rose from 5.8 to 6.9. Authors with
the candidate were slower on 39 of the 44 tasks also verified unaided.
The median difference on those pairs was 16 seconds. Reported cost per
success rose from $0.047 to $0.048. Fresh authors finished 43 of 45
matched follow-ups on the candidate and 44 on 2.8.

The candidate took four runs on partial shipments. The first report
caught fractional quantities. Later reports asked the manifest and
inventory to share the decision about closing a hold. That decision was
already visible on the first diff. On journey notices, 2.8 took six
runs and escalated a dispute about departures before the cutoff. The
candidate finished on time. Both versions left working code.

**Familiar packages.** The candidate solved three of five faulty drafts,
including Markdown exports. Both controls solved two. The second gain
over 2.8 was a completed submission on SQL formatting. The earlier
development comparison on ordinary workflows reached 44 of 46 by three
with each version. Its different starter rule and failure prompt make it
a separate experiment.

**Same opening test.** On the three earlier losses we replayed the exact
opening script and output from the earlier 2.8 author, charging each
author its recorded time and cost. All three submitted Rich and Markdown
correctly. All three missed Click. These replays are separate from the
familiar package sessions, where each author wrote an opening test.

### Which repairs escaped review?

On two readings of each of two partial Click fixes, 2.8 named a tested
failure twice and the candidate never did. A finding about repeated
reporting code did nothing to protect an interrupted exit. Both found a
discarded generator result in attrs twice. Both found a separate, real
[broken pipe failure](../../.context/research/interruptions.md#did-the-authors-test-the-same-thing)
on a Click repair that had passed the original checks.

We also gave both versions seven cases in pairs of fresh reviews.
Both respected the intended distinctions on exports, formatting and
independent tariffs. The candidate twice left the public helper alone but
objected to an outdated return type. Score the claim about the helper
separately from the verdict on the whole change.

The candidate answered all 20 disputes correctly. In the
[exception histories](../../.context/research/interruptions.md#what-justifies-a-reversal)
it left three steps unfinished out of 16. Both versions caught the two
faults with fresh history and passed the repairs. On the 51 smaller
changes, 30 of 34 planted problems reached the author with usable advice.
The candidate left 15 of 19 clean changes alone. Eight of 40 visible
issues had no match in the answer key. The median review took nine
seconds. All 51 reviews finished.

## Review sessions for 2.9

**Can an author finish in one repair?** The candidate asks for a small
example with the exact result the caller should get. If a rule assigns
a decision, the report should say who makes it. Reviewers get one batch
of lookups before the verdict. Tenet still retries failed requests.
It no longer races a second request against a slow response.

We compared the smaller candidate with the published 2.8.0 and an
unaided author on December 26. All authors used the same model, contracts,
editor, 18 turns, 300 seconds and $1 limit. In this trial the editor
required an explicit `finish: true` action. Authors could rerun a
previous test after an edit without rewriting it. We reused the
[20 captured package handoffs](#release-comparison), including four without
an edit. Eleven of the 16 diffs already passed the behavior checks.
These are familiar cases. They cannot establish a consistent advantage
over unaided work.

Each Tenet column shows verified submissions by runs one, two and three,
then by the deadline. A reply or retry counts. The unaided author gets
the entire budget. We kept all failed submissions, including working
code an author chose to withhold.

| Tasks | Total | Unaided | 2.8 | 2.9 candidate |
| --- | ---: | ---: | ---: | ---: |
| Ordinary workflows | 46 | 44 | 7 / 38 / 43 / 43 | 7 / 40 / 44 / 46 |
| Large workflows | 4 | 4 | 1 / 3 / 3 / 3 | 1 / 3 / 4 / 4 |
| Dispatch | 3 | 2 | 1 / 3 / 3 / 3 | 1 / 3 / 3 / 3 |
| Package attempts | 20 | 14 | 5 / 9 / 12 / 12 | 4 / 9 / 11 / 11 |
| With an edit | 16 | 14 | 5 / 9 / 12 / 12 | 4 / 9 / 11 / 11 |

Time in seconds, median and 90th percentile. The clock starts at handoff.
Every unsuccessful attempt costs the full 300 seconds.

| Tasks | Unaided | 2.8 | 2.9 candidate |
| --- | ---: | ---: | ---: |
| Ordinary workflows | 19.7 / 42.0 | 35.7 / 75.8 | 36.6 / 65.5 |
| Large workflows | 23.8 / 33.4 | 47.6 / 300.0 | 46.2 / 54.6 |
| Dispatch | 19.2 / 300.0 | 35.1 / 42.6 | 45.4 / 47.1 |
| Package attempts | 36.8 / 300.0 | 71.3 / 300.0 | 73.9 / 300.0 |
| With an edit | 19.1 / 300.0 | 52.9 / 300.0 | 58.2 / 300.0 |

### What slowed the author down?

On the 46 ordinary tasks the candidate cleared 35 of 38 first working
repairs immediately. The 2.8 control cleared 34 of 37. Both cleared
about 92%. The two fourth runs with the candidate expose different costs.

- **Partial shipments.** The manifest needed to share the shipment
  decision with the ledger. The first two reviews missed that a guard
  admitted fractions and numeric strings. All three attempts before
  the fourth failed independent checks.
- **Venue import.** The first report named the shared admission rule.
  The first working repair still duplicated the ID check. After the
  author shared that check, the next review objected to who committed
  the bookings. The first report could have covered both decisions.

Ordinary model requests fell from 1,671 to 1,444. Haiku asked for
additional lookups on 13 of 445 second turns, down from 47 of 452.
Both served about 70% of second-turn input tokens from cache.
Reported spend per verified submission rose from $0.047 to $0.049.
Provider charges for canceled calls can be missing.

Median author wait rose from 5.6 to 7.7 seconds on the opening review
and from 8.5 to 8.6 seconds on run two. The candidate took a median
31.8 seconds of turn time through the first correct pass, then 4.0
seconds in later turns. Medians of parts need not sum to the total.

Fresh authors completed 45 of 46 ordinary follow-ups on the candidate,
42 of 43 on 2.8 and 42 of 44 unaided. Both versions passed 42 of 43
matched follow-ups. On the candidate's rollback task the next author
threw for a zero distance. The check expected a return value of false.
On 2.8 the next author escalated a transit diversion.

### What happened on the package diffs?

**We held this build.** We required at least as many verified submissions by run
three as 2.8 on the 16 diffs. The candidate lost one and gained none.
Median completion rose from 52.9 to 58.2 seconds. Reported spend per
success rose from $0.071 to $0.089. On nine initially working diffs that
both the candidate and unaided author submitted correctly, the candidate
took a median 6.2 seconds longer. The candidate repaired two of five
faulty drafts, as did 2.8. The unaided author repaired three.

On Click, both versions passed an interrupted exit that could still leak
a traceback. The unaided author tested an interruption during exit and
fixed it. On Markdown, both assisted authors preserved a literal code
span the unaided submission lost. The candidate's author still escalated
after a pass. Their extra test mixed text with a literal replacement
under the legacy attributes extension. The accepted upstream change also
failed that test. We kept the original checks and submission scores.

On Rich the candidate passed working code. The author stopped to ask if
an empty line needed a style span even though the following text kept
its style. The 2.8 author stopped over a design objection. On the two
export tasks all three authors ran out of time or turns. All five
follow-ups succeeded in each group.

The four empty handoffs produced no verified submissions. Starting from
one of them, the candidate passed a TOML parser that allowed a dotted
key and a conflicting table. The author's test caught it. That makes two
false passes in 20 attempts for the candidate and one for 2.8. Counting
only the 16 actual diffs, each passed one broken change.

### What we tried first

The first candidate asked for every distinct input and restricted Haiku's
last turn to the verdict. It verified 44 ordinary tasks by the deadline
against 45 for 2.8. Cost per success rose from $0.048 to $0.064. On the
16 package diffs it verified eight by run three against 13 for 2.8.
[Longer reports and lost cache hits](../../.context/research/interruptions.md#what-happened-on-the-second-run)
led us to drop those changes.

The first editor also let authors rerun a passing script on unchanged
files until time ran out. We limited the shortcut to edits and expired
results for all three authors. Compare each candidate to its own control.
In a separate test we replayed eight saved author decisions twice per
editor. The 2.8 editor produced 15 usable actions in 16 attempts, the
revised one 10. Each hit one output cutoff. The revised editor also tried
several actions on five turns that allowed only one. Both submitted on
all four clean controls.

### Checked separately

- Fresh readers of the same findings grouped two ways proposed keeping
  empty labels and choosing prices in the offer module. One reader of
  the revised report gave two quote characters for an empty string.
  The planned edits showed no clear advantage.
- On six fixed histories the smaller candidate blocked all six trees
  that failed behavior checks and cleared a different valid label repair.
  One 2.8 review was unfinished. When two owners explicitly required
  opposite results for an empty label, each binary completed one history
  correctly and left the other unfinished.
- The candidate cleared a valid Click alias three times, 2.8 twice.
  Both caught all three errors using an unnormalized name. The candidate
  distinguished required from optional spacing, shared from independent
  fees and public from retired helpers twice each. It missed one of two
  unused private helpers.
- Both candidate trials retained an exception through a harmless edit
  and reopened it for a second caller. One 2.8 trial was incomplete.
  All seven [Rich replies](#what-changed-in-a-reply) survived reload,
  including three correct narrowings. All 20 reason decisions matched.
- Toolshed authors saw usable advice for 30 of 34 planted problems.
  The candidate left 18 of 19 clean changes alone. A reviewer on the
  repair log ran out of time at 110 seconds. Two fresh repeats caught
  the problem in 15 and 18 seconds. The timeout stays in the results.

## Review sessions in 2.8

**Can the author trust the next report?** A reply can now narrow a finding.
The checker supplies the corrected explanation and “Done when”. The saved
review keeps that version under the same number. The author can act on
the part that remains without undoing behavior the checker agreed to keep.

We kept 2.7's review sequence and instructions for settling earlier findings.
Reviewers ask why callers must agree today. Checkers look for a small example
and a check that would expose an incomplete fix. Only a checker judging a
reply gets the instructions for handling reasons.

### Release comparison

On December 26 we chose the alphabetically first incident in each
repository in each of the fifth and sixth sets. Claude Haiku 5.5 at low
effort drafted 20 changes using [package sessions](#package-sessions).
Drafting took a median 29.2 seconds and $0.28 in total. Four authors
used all their turns without making an edit. We kept all four. These are familiar tasks, useful
for regression checks. The [test for a consistent gain over unaided work](../../.context/evaluation.md#decide-what-to-keep)
still requires two unseen batches. This comparison cannot establish that gain.

We used the same editor, current contracts, starting files, 18 turns,
300 seconds and $1 limit for all three authors. We counted replies and
retries. The clock starts at handoff. An unsuccessful attempt costs 300
seconds. Each assisted author needed a live pass on the submitted tree.
Both Tenet columns show verified submissions by runs one, two and three,
then by the deadline. Unaided authors had the full budget.

| Tasks | Total | Unaided | 2.7 | 2.8 candidate |
| --- | ---: | ---: | ---: | ---: |
| Ordinary workflows | 46 | 42 | 8 / 40 / 45 / 45 | 7 / 38 / 43 / 45 |
| Large workflows | 4 | 4 | 1 / 4 / 4 / 4 | 1 / 4 / 4 / 4 |
| Dispatch | 3 | 3 | 1 / 3 / 3 / 3 | 1 / 3 / 3 / 3 |
| Package attempts | 20 | 14 | 6 / 12 / 12 / 12 | 4 / 11 / 11 / 11 |
| With an edit | 16 | 14 | 6 / 12 / 12 / 12 | 4 / 11 / 11 / 11 |

Time in seconds, median and 90th percentile, including unsuccessful attempts.

| Tasks | Unaided | 2.7 | 2.8 candidate |
| --- | ---: | ---: | ---: |
| Ordinary workflows | 22.7 / 47.8 | 37.7 / 62.7 | 37.4 / 71.6 |
| Large workflows | 29.0 / 53.1 | 40.9 / 47.8 | 43.9 / 55.7 |
| Dispatch | 25.3 / 68.5 | 41.7 / 42.3 | 39.0 / 44.8 |
| Package attempts | 64.6 / 300.0 | 86.1 / 300.0 | 176.1 / 300.0 |
| With an edit | 38.7 / 300.0 | 52.4 / 300.0 | 69.2 / 300.0 |

On ordinary workflows a first review took a median 15.5 seconds and all
rechecks together took 8.2, up from 14.5 and 8.0. Cost per verified
submission rose from $0.044 to $0.049. Fresh authors finished 44 of 45
follow-ups after the candidate, 45 of 45 after 2.7 and 39 of 42 after
unaided work. The missed follow-up allowed a passenger to get off in a
cancelled segment. Both starting implementations of the timetable were
identical. Only the 2.7 author also updated the README. The later edit
filtered boarding stops but left the destination check unchanged.

### What kept reviews open?

The 2.8 candidate cleared 30 of 37 first working repairs immediately.
2.7 cleared 32 of 37. Both fell short of [90%](../../.context/evaluation.md#decide-what-to-keep).
Six of the seven interruptions involved an ownership or duplication rule.
For example, the cart applied the right price but bypassed the offer
module that owns price selection. One interruption was avoidable. The
checker asked for an alert on a departure before the query time. The
author cited the cutoff and cleared it without editing.

Two ordinary changes reached a fourth run. In the studio, the author
retired a helper and moved the access decision without updating its owner.
The first report could have named that constraint. On the calendar, the
third review passed. The author then edited the documentation and had to
verify that tree too. Both versions passed an incorrect empty catalog
label and missed a second interrupt during Click's error handling.

On package diffs, the candidate cleared multipart metadata on run four.
The author had no turn left to submit. The first edit passed the behavior
checks, but multipart recovery lost byte text and duplicated extraction.
Combining the paths then broke diagnostics for invalid input. A PDF author
escalated with a working checkbox fix after one review and never verified
it. In the other direction the 2.7 author kept editing the SQL formatter
after a third-run pass and used all 18 turns. The candidate finished in two.

On TOML, the candidate correctly flagged a second escape implementation
and an obsolete helper. The author edited until the last turn and never
requested a second review. On Markdown, the candidate showed how a deep
tree still exhausted the call stack. That author submitted in two runs.
The 2.7 author exhausted the budget after the first report.

Of 16 package diffs, 11 already worked and five were faulty. No author
broke a working draft by the end. Both the candidate and unaided authors
fixed three of the five. 2.7 fixed two. All three failed the array export
and Click interrupt tasks. Against 2.7 the candidate had two wins, three
losses and 11 ties by run three. Against unaided work it had no wins,
three losses and 13 ties. All three losses ended with code that passed the
behavior checks. None was submitted. The candidate was slower on five of
nine initially working diffs both it and the unaided author submitted
correctly. The median extra time was 1.9 seconds, the 90th percentile 36.

**Release decision.** We kept the correction and the focused guidance.
The candidate missed our targets for first repairs, speed and matching
2.7 by the third run. These results do not establish a general improvement
in repairs or convergence.

### What changed in a reply?

We replayed a [Rich dispute](../../.context/research/interruptions.md#which-change-helped)
on the original files. In two of three trials the checker kept uppercase
`Y` working by default and narrowed issue 2 to the opt-in case. Once it
read the request for exact matching as applying to existing confirmations
too. It refused three false claims and accepted an explicit owner exception.
All seven reports matched after reloading. Persistence worked even when
the judgment was wrong.

The first reply check scored 18/20. The checker accepted an incorrect
description of a database constraint and a preference for a different
error convention. We changed only the instructions for judging reasons.
The checker must look for repository evidence before treating a claim as
external. It scored 20/20 and refused each disputed reason in three more
trials. These are [known cases](../../.context/research/grading.md#check-the-checker-separately).

The session tables retain the results from before that final reply change.
Two candidate sessions used a reply. We replayed each disputed finding on
its original tree. The checker again accepted the departure cutoff and
the explanation of Click command aliases. Both decisions survived reload.

In two [exception sequences](#when-a-reason-stops-applying), 2.8 kept
the exception through an unrelated edit, reopened the original issue
when another caller appeared, cleared the repair and caught both faults
again after restoration. One of two 2.7 reviews of the new caller was
unfinished. Its other sequence completed.

### Design objections and missed faults

- We replayed the first diff that drew a duplicate-decision objection in
  each of the [seven earlier losses](#where-the-seven-losses-came-from).
  The pool manager report traced two lookups for the same host to different
  keys. It preserved the requested 16,384-byte default. The 2.7 report asked
  the owner to choose a default again. On Click the opposite happened.
  The candidate asked the owner to resolve a conflict about exporting raw
  help that the request already settled. These were fresh reviews of saved
  files, without the earlier conversation.
- In [paired checks](#change-one-requirement), both versions flagged all
  four shared tariffs and left all four independent ones alone across both
  starter rules. Both respected the public helper in four trials. The
  candidate caught all four explicit retirements and one of four unused
  private helpers. 2.7 caught two retirements and three private helpers.
  Several reports raised a separate type declaration problem. We counted
  only the requested distinction. Both versions identified the requirement
  to preserve spacing in both trials and allowed the requested spaces
  in both controls.
- In [Toolshed](#run-them), 2.8 gave usable advice for 30 of 34 planted
  problems. All 19 clean changes passed. Three visible issues did not
  match the expected findings. All 51 reviews finished. The median was
  nine seconds. The [recorded 2.7 run](#other-checks-in-27) caught 31
  and cleared 16. Individual judgments vary.

### What we left out

We dropped a wider prompt rewrite. On the same 46 ordinary tasks it
verified 44 by run three against 43 for 2.7. It cleared 33 of 37 first
working repairs immediately, compared with 35 of 38 for 2.7. Four of
its reviews were unfinished. On a digest opt-out, it caught the backlog
bypass but passed a repair that still sent another message if a customer
opted out between attempts. The narrower instructions kept the check for
a state change. That author fixed the retry in two runs.
On the 16 package diffs the wider rewrite verified 13 by run three,
compared with 14 for 2.7 and 14 unaided by the deadline.

## Can the author finish the repair?

**We kept 2.7 after this trial.** On 47 actual diffs the candidate verified
27 by the third run. The same editor verified 30 with 2.7 and 33 unaided.
Tenet still costs time on working drafts. A useful finding can also
arrive too late for the author to finish.

On December 26 we froze two new batches of 30 package tasks, three per
batch from each of ten projects. Each has a follow-up for a fresh author.
We checked the symptom on the starting revision, the accepted change and
the next request. These are selected checks, not entire upstream test
suites. The contracts are ours.

Claude Haiku 5.5 at low effort stopped at the first applied edit. We kept
the files, visible reads and test history. Drafting took a median 49.8
seconds and $1.12 in total. Twelve attempts exhausted their turns and one
ran out of time without an edit. We retained all 13 empty starts.

Three independent authors resumed each [handoff](#package-sessions) in
rotating order. Each had 18 turns, 300 seconds and $1. They used the same
model, rules and [recovery after a cutoff](../../.context/research/interruptions.md#when-the-editor-loses-a-turn).
On nonempty drafts each tested the change before seeing feedback. For
assisted authors, Tenet ran alongside that test. We counted each command,
including replies and retries. A verified submission required the author's
decision to finish, passing checks for new and existing behavior and, with
Tenet, a complete live pass on that tree. Unsuccessful attempts cost 300
seconds. These figures exclude drafting.

### Submissions from the same starting point

| Starting point | Unaided | 2.7 by run 3 | Candidate by run 3 | 2.7 final | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ninth batch, 30 | 16 | 16 | 15 | 17 | 17 |
| Tenth batch, 30 | 18 | 15 | 12 | 15 | 14 |
| Both, 60 | 34 | 31 | 27 | 32 | 31 |
| Working diff, 25 | 22 | 22 | 20 | 22 | 21 |
| Faulty diff, 22 | 11 | 8 | 7 | 9 | 10 |
| Empty, 13 | 1 | 1 | 0 | 1 | 0 |

The candidate was 2.8.0-rc.5. Against unaided work it had zero wins,
one loss and 29 ties by run three in the ninth batch, then zero wins,
six losses and 24 ties in the tenth. The paired difference was −11.7
percentage points, 95% score interval −22.2 to −4.9 assuming independent
incidents. Each loss came from a different project. Dropping one project
at a time left a deficit of six or seven. Against 2.7.0 at three runs
it won three, lost seven and tied 50.

On the 47 nonempty drafts the candidate verified 12 by run one, 24 by
two and 27 by three. It needed six to reach 31. It cleared seven of ten
first working repairs immediately. Two of 91 reviews were incomplete.
Four passed faulty changes. 2.7 cleared eight of ten, completed all 80
reviews and passed six faulty changes.

| On those 47 diffs | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Median completion time | 64.6 s | 65.9 s | 80.5 s |
| 90th percentile | 300 s | 300 s | 300 s |
| Median first review | — | 12.6 s | 13.1 s |
| Median wait per recheck | — | 10.3 s | 10.5 s |
| Cost per verified submission | $0.028 | $0.102 | $0.122 |
| Final trees passing the checks | 37 | 36 | 34 |
| Sessions with repeated cutoffs | 8 | 14 | 17 |

On 20 working diffs both the candidate and unaided author verified,
the candidate was slower 11 times. The median difference was +2.9
seconds and the 90th percentile +14.4. On the 27 follow-ups both
still needed after verified submissions, the fresh author succeeded
23 times after the candidate and 20 after unaided work. Against 2.7
the counts were 23 and 22 on 26 matched follow-ups.

**What if authors choose when to test?** We took the first nonempty
draft alphabetically in each project and batch. One group had none.
In 19 separate `--author-led` sessions the unaided author verified
14 changes, 2.7 verified 14 and the candidate verified 12 by run three
and 13 by the deadline. Median times were 40.7, 50.3 and 83.9 seconds.
Of nine initially working drafts both the unaided author and candidate
verified, the candidate took longer on six. Its median extra time was
14.4 seconds and the 90th percentile was 189.6 seconds.

**Did the first report deserve the interruption?** Independent agents
read the public request, source, diff and each opening issue with version
labels and later outcomes hidden. We counted a material false demand
even alongside a real problem. The candidate interrupted 31 of 47 diffs.
38 of 45 issues held up. Six reports contained a false demand, four
alongside a valid issue. With 2.7, 29 of 33 issues held up across 27
reports. Four reports contained a false demand. These are judgments
about the opening advice. We cannot charge every later edit to it.

### Where the seven losses came from

Six candidate trees eventually passed the selected behavior checks.
That does not settle every issue in the report.

- **Two late submissions.** Click's raw help took six runs. One
  reviewer asked the author to preserve metadata truncation against
  the request. Another caught a genuinely missing import. Pathspec's
  inventory took four. A reviewer twice returned an invalid answer.
  The retry found a real duplicate decision on the unchanged files.
- **Four unsubmitted changes that passed the checks.** An author
  escalated a shared decoding decision in Marshmallow. A Packaging
  author started without a diff and ran out of turns with two places
  normalizing labels. The Rich JSON author hit six cutoffs and ran out
  of turns. On urllib3 the author confirmed that two ways of requesting
  the same pool chose different defaults. The original checks missed
  that fault. The report also asked to change standalone connections
  outside the manager request.
- **One broken change.** The attrs author escalated after a custom
  initializer broke package import. The review focused on a duplicate
  decision about setter hooks.

Two wins arrived after the target. On attrs, removing a duplicate slot
still left writes going to a different place. 2.7 explained that risk up
front. The candidate took four runs. Rich ANSI took five. The third
report claimed that a carriage return erased earlier text. The decoder
had already split the lines. The author rewrote working code. The next
report caught a real failure on text containing only escape codes.

All three authors submitted a faulty change to `concurrent_tee`.
They checked `copy.copy`. Forking an existing reader through the
function itself consumed the original. Make that entry point explicit
in a future public example. Keep these grades.

### Ordinary edits and migrations

| Of 46 ordinary workflows | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Verified by run 3 or unaided deadline | 44 | 45 | 41 |
| Verified by deadline | 44 | 45 | 43 |
| Follow-ups passed | 43/44 | 44/45 | 42/43 |
| First working repairs cleared | — | 37/38 | 27/36 |
| Median and 90th percentile | 21.8 / 35.0 s | 36.5 / 60.6 s | 41.9 / 92.8 s |
| Runs | — | 92 | 104 |

The candidate passed three faulty ordinary edits. It missed a mute
between send attempts, an unknown stock code and a blank label.
On venue import the author had working code on run two. The report
switched between accepting and rejecting zero-length bookings.
The README requires start before end. The author escalated after
eight runs and 209 seconds. We [replayed the same edits](../../.context/research/interruptions.md#which-inputs-count)
with different evidence.

On four large migrations the candidate verified three, both controls
four. It missed a valid cutoff of zero. All authors finished the three
dispatch tasks. The candidate passed two faulty versions of failover
before the author fixed the final send status and the lost backup
route. It needed four runs. 2.7 caught both on the first report.

**Deliberately partial repairs.** On the 12 [package patches](partials)
the candidate verified eight by run three and nine by the deadline.
2.7 verified six and unaided authors ten. Median times were 148, 229
and 60 seconds respectively. The candidate passed four faulty trees,
twice as many as 2.7. Both assisted authors eventually had nine trees
that passed the behavior checks. The difference in submissions came
from getting working changes through review.

### What the narrower checks tell us

After self-review we clarified which fields a checker should omit
and which concrete inputs a grouped report must keep. We tested those
edits separately as 2.8.0-rc.6. The session tables above retain the
original measurements.

- On Toolshed, authors saw useful advice for 28 of 34 planted problems.
  17 of 19 clean changes passed. All reviews completed. The checker
  judged 19 of 20 [reasons](#run-them) as expected. After rejecting
  [ambiguous reply verdicts](../../.context/research/interruptions.md#which-change-helped),
  a separate repeat scored 18 of 20. It accepted the claimed cascade
  in `delete-cancelled-bookings` and the boolean return in
  `take-back-one-pass`. Both cases expected refusal.
- Across two trials on eight pairs, the first report caught the serious
  fault 13 of 16 times alone and 12 beside an easier fault. Both reached
  the author five times. 15 of 16 clean controls passed.
- Both versions met every expected decision in two runs through the
  exception history. On the wording contrasts the candidate left the
  public helper alone in all six readings and asked to remove it in
  all six after retirement. It separated shared fees from independent
  prices every time. When spaces were allowed it still raised an
  independent concern about wrapping twice in three readings.

## Starting at the first edit

**We kept 2.7 after this trial.** We want an agent to choose Tenet on the
next diff. An objection can be sound and still take the author further
from a working submission. This trial measured the whole session.

We chose six new maintainer changes per package across ten Python
packages. Each batch had three from each package. We checked the starting
and accepted versions, including 20 follow-up requests. We froze the
[decision criteria](../../.context/evaluation.md#decide-what-to-keep),
binaries and all [handoffs](#package-sessions) before scoring either batch.
The first trial counts throughout, including interruptions. The contracts
are ours. We ran selected behavior checks in place of each project's
full test suite.

Claude Haiku 5.5 at low effort wrote the first edit and continued from it
in three independent sessions in rotating order. One author worked alone,
one used 2.7.0 and one used 2.8.0-rc.4. Both binaries got the same
candidate rules. Each author had 18 turns, 300 seconds and $1 after
handoff. All three got the same finish reminder and help after a cut-off
reply. On a nonempty draft each author started by testing it. Tenet ran
concurrently with that turn and with tests on edits sent for review.
We charged unsuccessful attempts the full 300 seconds.

### Did the review save work?

| Batch | Unaided | 2.7 by run 3 | Candidate by run 3 | 2.7 final | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Seventh | 21 | 19 | 20 | 19 | 20 |
| Eighth | 24 | 20 | 19 | 20 | 21 |
| Both | 45 | 39 | 39 | 39 | 41 |

Against full-budget unaided work the candidate won one and lost two
by run three in the seventh batch, then lost five with no wins in the
eighth. The pooled difference was −10 percentage points, with a 95%
paired score interval of −20.9 to −1.0 assuming independent incidents.
Omitting one package at a time gave −13.0 to −7.4 points. The win came
from Markdown. More Itertools and TOML Kit accounted for two losses
each, Packaging, Rich and sqlparse one each. The rest tied.

Against 2.7 by run three the candidate won four, lost four and tied
52 times. The interval ran from −10.6 to +10.6 points. By the end
it had six wins and four losses against 2.7, two wins and six losses
against unaided work.

| Starting point | Count | Unaided verified | 2.7 verified | Candidate by run 3 | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Already working | 39 | 39 | 35 | 33 | 33 |
| Failed behavior checks | 9 | 6 | 4 | 5 | 7 |
| No edit | 12 | 0 | 0 | 1 | 1 |

All three authors fixed the same six broken drafts by the final
checks. Two of those 2.7 repairs never reached submission. Only the
candidate fixed the SQL token cursor. It took four reviews. Its only
win by run three over unaided work started without an edit. Tenet first
saw that Markdown patch after the author wrote a working solution.

The final trees passed on 45 tasks unaided, 45 with 2.7 and 46 with
the candidate. Five working candidate trees lacked a submission.
Four authors asked for a decision and one used every turn. On the
remaining unsuccessful attempts, three escalated, nine used every
turn, one timed out and one submitted faulty code. Both binaries
passed two faulty trees. No incomplete review counted as a pass.
Twelve 2.7 sessions and 11 candidate sessions never reached review.

On follow-ups where both first submissions worked and the next task
still needed work, the candidate passed 16 against 15 unaided out of
16, and 15 against 14 with 2.7 out of 15. The other pairs started
with a failed submission or an already solved follow-up.

| From handoff | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Verified by runs 1 / 2 / 3 | — | 25 / 36 / 39 | 22 / 36 / 39 |
| Reviews including replies | — | 67 | 82 |
| First working repairs cleared | — | 3/6 | 5/7 |
| First review when launched, median / p90 seconds | — | 10.2 / 16.5 | 10.8 / 17.8 |
| Time waiting on each recheck, median / p90 seconds | — | 9.3 / 16.0 | 9.5 / 18.5 |
| Total wait beyond author work, seconds | — | 320 | 572 |
| Completion median / p90 seconds | 35.8 / 300 | 62.0 / 300 | 60.1 / 300 |
| Cost per verified submission | $0.022 | $0.069 | $0.077 |

Capture took a median 43.8 seconds, p90 106.6, and about $1 total.
Eleven authors ran out of turns and one ran out of time before making
an edit. From handoff, 51 unaided replies, 106 with 2.7 and 108 with
the candidate hit the output limit. The shorter recovery advice still
left 11 candidate sessions with repeated cutoffs. Both batches had
author errors on final turns. These attempts stay in the totals.

**On just the 48 in-progress diffs**, 45 verified unaided, 39 with
2.7 and 38 with the candidate by run three. The candidate eventually
verified 40. Median completion times were 33.6, 50.1 and 52.8 seconds
respectively. The unaided p90 was 89.1 seconds. Both assisted groups
reached the 300-second penalty.

On working drafts verified by both authors, the candidate was slower
in 18 of 33 pairs against unaided work. Median added time was 1.4
seconds, p90 45.3. Against 2.7 it was slower in 13 of 31 pairs,
median −3.1 seconds, p90 +24.2. On the six broken drafts both the
candidate and unaided authors verified, the candidate took longer
every time. Median added time was 24.8 seconds.

**What if authors choose their opening move?** In a separate diagnostic
we removed the compulsory opening turn and automatic first review.
We took the first nonempty draft alphabetically per project in the
seventh batch. Nine of ten already worked. The candidate and unaided
authors verified those nine, 2.7 verified eight. The candidate took
longer in eight of nine matched successes against unaided work,
median +19.9 seconds. This small repeat suggests the shared opening
test can hide a real cost. Keep it separate from the main results.

### What got in the way

Readers with the version labels hidden checked the 42 opening reports
that raised issues on the shared edits. The candidate interrupted 23
of 48 drafts, 2.7 interrupted 19. Two candidate objections lacked
grounds. Palette matching and terminal color conversion had different
jobs. The package installer had redundant guards, but the lock format
already excluded the alleged disagreement. Both authors edited and
requested a second review. They finished in 83 and 43 seconds versus
38 and 36 unaided. Two more candidate reports made false claims about
current behavior alongside valid design issues, in Markdown escaping
and TOML time replacement. A fifth overreached on regression coverage
for operator spacing. Keep these judgments separate from the hidden
tests and from the time spent on valid findings.

- **A correct finding can lead to a bad fix.** The first SQL patch
  handled two `CASE` expressions separated by a comma. Tenet found
  a different problem with a procedural `END CASE`. The repair kept
  track of `END` across punctuation. The second review caught a
  semicolon, the author fixed just that separator, and run three
  cleared code that still broke the comma case. The author submitted it.
  When we replayed both inputs through all four APIs, the unaided,
  2.7 and upstream versions all swallowed the statement after `END CASE`.
  None of the three submissions handled both cases.
- **A reply can contradict the instruction above it.** In Rich,
  `Confirm` had always accepted uppercase `Y`. Run two demanded a
  retry by default. Run three conceded the old behavior and identified
  a real problem with the new option, but still printed the original
  demand. The author escalated. Only 2.7's final version accepted
  `YES` with the option enabled and choices `Yes` and `No`.
- **A fast review can trigger a long wait elsewhere.** The five
  window functions had to agree on valid widths. Both versions
  identified duplicate checks. The candidate's first review finished
  during the author's test. The author then lost 258 seconds to
  16 cut-off replies without changing a file. With 2.7 the author
  shared the check and finished in 44 seconds.

These extra probes leave the frozen scores intact. In More Itertools,
only the candidate author's unsubmitted edit recognized the same key
in both orders of `{1}` and `frozenset({1})`. The earlier version that
Tenet passed missed one order. The author kept checking after the pass.

**Two sessions went past three runs.** On the SQL cursor change,
Tenet traced a double advance that the author's first test missed.
Run two identified two formatting callers still using the old starting
index. Run three saw a working repair but questioned the new handling
of `None`. Run four passed at the cost of a change to that untested
input. The whole session took 266 seconds. In TOML Kit the first pass
missed a wrong column. The author caught it. Run two exposed a missing
method. Run three had working code and a shared ownership objection.
The next edit broke an import. Run five cleared the repair after
195 seconds in all. Neither case supports stopping at a fixed run count.

### Ordinary changes and migrations

| On 46 ordinary changes | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Verified by runs 1 / 2 / 3 | — | 7 / 39 / 44 | 7 / 33 / 42 |
| Verified by the end | 43 | 45 | 43 |
| First working repairs cleared | — | 31/37 | 27/37 |
| Four or more runs | — | 1 | 3 |
| Median / p90 seconds | 24.1 / 44.2 | 36.9 / 71.4 | 41.6 / 82.2 |
| Cost per verified change | $0.006 | $0.045 | $0.056 |
| Follow-ups passed | 42/43 | 43/45 | 41/43 |

The candidate was slower in 35 of 41 pairs verified with and without
review. The median difference was +15.2 seconds and p90 was +37.1.
Of 41 comparable follow-ups, 39 passed after the candidate and 40
after unaided work. Against 2.7 both passed 41 of 43. Each binary passed
one faulty tree. On a partial shipment the candidate passed a manifest
showing five units instead of two. The author's own probe caught it.

Three candidate sessions went past run three. The calendar author
changed working pagination after a pass. A later report demanded support
for a zero interval outside the documented domain. The venue import
author faced conflicting advice on invalid time slots and an interrupted
review. Neither submitted. The venue move author investigated a bad
test after a pass. A late objection about duplicate lookup led to
another repair. Run five passed. With 2.7 the five-run session concerned
authorization, a leftover helper, ownership and stale cache instructions.

All four large changes and their follow-ups passed in all three arms.
The candidate needed a median of two reviews and a p90 of three.
The 2.7 authors needed two at both thresholds. Median times were
33.9 seconds unaided, 38.7 with 2.7 and 46.7 with the candidate.
On dispatch both assisted authors verified three of three by run three
and completed all follow-ups. Two unaided submissions verified.

### Check one decision at a time

[Changing one requirement](#change-one-requirement) gave 36 reviews
per binary. With the version labels hidden, readers judged the intended
distinction correct in 36 candidate reviews and 34 with 2.7. Both 2.7
errors used the old rule. One missed an unused private helper and one
asked to delete a public export. Both binaries distinguished the two
spacing requirements. Twice the candidate also claimed an SQL line
break with the defaults that required `indent_columns=True`. Target
accuracy alone would hide those false alarms.

In [16 pairs](#independent-faults) across eight workflows, the serious
fault reached the author 13 times alone and 12 alongside the easier one.
The easier fault reached the author 11 times alone and eight together.
Only four combined reports caught both. All 16 clean controls passed.

On [Toolshed](#run-them) the author got usable advice on 30 of 34
planted problems. Fifteen of 19 clean changes passed. Reviewers caught
29, checkers 31 and the final report 30. In two cases grouping allowed
a success response for a failed request. Two misses never surfaced,
a duplicate database index and a message offering a retired extension.
Of 38 visible issues, six matched no target. These included a real
non-atomic booking change and a false alarm on an unchanged setter.
Reviews took a median of 10 seconds. The 20 scripted disputes all
received the expected answer. Across three exception sequences per
binary, both eventually recognized the new caller and the repair.
Three candidate invocations across two sequences needed a retry.
Each explicitly left review unfinished.

### Replaying earlier failures

On 12 deliberately partial fixes the candidate ended with 11 working
trees, 2.7 with eight and unaided authors with ten. Both assisted
groups verified seven submissions by run three and eight by the end.
Unaided authors verified ten. Median times were 70 seconds unaided,
158 with 2.7 and 112 with the candidate. The candidate gave six passes
on faulty code, 2.7 gave eight. The candidate submitted a broken SQL
splitter. Its tests covered one loop or lock clause. Two still failed.

Three candidate authors used all their turns with working changes to
footnotes, package headers and SQL hints. The hints author reached
four reviews. The last report objected to mixed comments even after
the author's examples worked in both orders. The other four-run case
concerned quoted paths in dotenv. A legacy path needed another fix and
the last edit added a comment. On comparable follow-ups the candidate
verified nine of 12 against eight unaided and seven of ten against
six with 2.7.

On 12 accepted upstream fixes all three authors verified 11 submissions.
Median times were 42 seconds unaided, 84 with 2.7 and 93 with the
candidate. The candidate raised issues on six opening diffs. An
accepted fix can still break a contract. On dotenv precedence one
review failed to settle a previous issue. After four runs the author
timed out with code that passed the saved checks. On 14 comparable
follow-ups the candidate and 2.7 each verified ten. Against unaided
work the candidate verified ten of 14 and unaided authors verified 11.

We replayed the [six previous losses](../../.context/research/interruptions.md#six-losses-six-different-decisions)
and the one broken starting patch from that trial. On the six working
drafts the candidate verified four within three runs, 2.7 verified five
and unaided authors verified all six. The public helper survived.
SQL wrapping and Marshmallow validation passed immediately. That
validator still had the [leading-dot problem](#what-the-scores-miss)
outside the original checks. The backtick fix cleared in two runs.
The Click author escalated over attached values. The Packaging
author ran out of turns. All three authors submitted the broken
multidimensional export. Both binaries passed it.

An earlier development build, 2.8.0-rc.3, verified only two of those
six by run three and three by the end. On the ordinary workflows it
verified 44 of 46 by run three and 45 by the end. On partial fixes
it verified six of 12 by run three and eight by the end. We clarified the
search tool description before freezing rc.4. The repeats varied in
both directions. Keep development runs out of the two new batches.

## Starting from a real diff

What does Tenet add once an agent has written a patch? We selected 60 new
requests from ten public Python packages. A fresh Codex agent for each task
saw the original source, request and public example. It could run tests in
the same isolated Python environment. All 60 submitted edits. We froze every
patch, both binaries and the [decision criteria](../../.context/evaluation.md#decide-what-to-keep)
before scoring either batch. The starting test result never determined inclusion.

Three fresh Claude Haiku 5.5 authors at low effort continued each patch
in rotating order. One worked unaided, one used 2.7.0 and one used
2.8.0-rc.2. Each had 18 turns, 300 seconds and $1 from handoff. The
original coding agents' time and cost are outside this comparison.
A verified submission had to arrive on time and pass the request and
preservation checks. Assisted authors also needed a complete live pass
on the submitted files. Every invocation of `tenet` or `tenet reply`
counted as one run. We kept the first trial of each change.

**The candidate did not earn a release.** By run three, all five wins
against unaided work came from completing a change whose starting and
unaided final versions both passed the checks. Four unaided authors used
all their turns. One asked for an owner decision.

| Batch | Unaided | 2.7 by run 3 | Candidate by run 3 | 2.7 final | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fifth | 28 | 27 | 26 | 29 | 27 |
| Sixth | 25 | 28 | 26 | 28 | 27 |
| Both | 53 | 55 | 52 | 57 | 54 |

Against full-budget unaided work, the candidate won one and lost three
in the fifth batch, then won four and lost three in the sixth. Overall
it had five wins, six losses and 49 ties. The difference was −1.7 percentage
points, with a 95% paired score interval from −13.5 to +10.1 assuming
independent incidents. Dropping one repository at a time gave differences
from −5.6 to 0 points. TOML Kit accounted for two wins. sqlparse had one
win and two losses. Click and Marshmallow each split a win and a loss.
More Itertools and Packaging each had one loss. The rest tied.

At three runs each, the candidate had three wins, six losses and 51 ties
against 2.7. The interval ran from −16.2 to +5.6 points. At the end the
candidate won five and lost four against unaided work, and won one and
lost four against 2.7.

| All 60 attempts | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Verified by run 1 / 2 / 3 | — | 47 / 54 / 55 | 40 / 49 / 52 |
| Final trees passing behavior checks | 59 | 59 | 58 |
| Working trees without verified submission | 6 | 2 | 4 |
| Working drafts cleared immediately | — | 51/59 | 43/59 |
| Faulty passes / incomplete reviews | — | 2 / 0 | 2 / 0 |
| CLI invocations / review model requests | — | 80 / 1,009 | 92 / 1,231 |
| Unusable author answers / turns | 38/578 | 30/309 | 37/358 |
| Median / 90th percentile seconds charged | 85 / 300 | 42 / 124 | 47 / 219 |
| Estimated dollars per verified submission | 0.029 | 0.038 | 0.058 |

Each failure cost the full 300 seconds. Reviews and tests could overlap.
The median first review took 11 seconds with 2.7 and 12 with the candidate.
At the 90th percentile, later reviews added 13 and 27 seconds respectively.
Concurrent sessions shared a machine and provider. Of 37 unusable candidate
answers, 32 hit the output limit. Three additional model requests failed.
Four attempts, including follow-ups, ended with a turn error. Both
batches returned a nonzero status. We counted those failures. Every assisted
session reached review.

**Only one draft failed the behavior checks.** In More Itertools the
candidate correctly identified that renaming `cols` broke keyword calls.
It missed another promise. A list inside a row must remain one cell when
the caller supplies a column count. All three final trees failed. With
just one such starting point, this experiment says little about repair
rates. On a working SQL draft the candidate asked to preserve unspaced
commas when wrapping was off. The request explicitly required spaces
within a line. The author followed the advice and Tenet passed the
regression. The original scores stand.

**Four candidate sessions reached run four.** The author finished two,
one by defending a public helper and one by fixing the treatment of an
unmatched backtick. An author escalated a question about tab width in Rich.
In Click the second review passed, further edits reopened completion
problems and time expired after six invocations. A seventh request ran
out of time preparing the snapshot. We excluded that unlaunched command
and kept the failed session. Both fourth runs with 2.7 ended in success.
After scoring, we corrected the invocation counter and made the editor
distinguish provider failures such as rate limits from rejected edits.
These changes left the saved sessions and their scores intact.
Independent readers saw the disputed reports, contracts and alternative
diffs with version labels and scores hidden. We kept their observations
separate from the original behavior scores.

**Can another author build on the change?** We planned 31 follow-ups.
On the 16 that still needed work on both verified submissions, the
candidate's successors passed 12 versus 14 after unaided work. Against
2.7 the matched counts were 12 and 14 of 15. The candidate already solved
ten follow-ups, 2.7 solved 13 and unaided work solved 11.

### What the scores miss

**A real repair can still need an owner.** In Marshmallow a field could
write to `.count` and skip validation. After scoring, we tried a batch with
one negative count. The unaided and 2.7 versions kept the bad value.
The candidate rejected it under the right external key and kept the good
data. The author escalated a separate objection about two implementations
of dotted paths. All three final versions passed the original checks. The
candidate alone lacked a verified submission.

**A cleanup can break a caller.** A streaming rewrite stopped calling
`raise_`, which More Itertools still exported and declared in a type stub.
The candidate asked the author to delete it, then to restore it, then to
delete it again. The author explained the public import on run four and the
checker accepted the exception. All three final versions kept the helper.

We tested a short reminder about public entry points in the cleanup rule
alone. Across three readings with each binary, the original rule raised
an objection on that patch once in six readings and the revision twice.
Both rules caught all six instances of an unused private helper and left the documented
public helper alone each time. Both caught the explicit retirement once in six readings.
These are repeats on four examples. We kept the shorter rule.

**A shared implementation can lose a difference that matters.** On a
maintainer's working patch in More Itertools, `locate` and `replace` both
removed padding before calling a predicate. Tenet asked the author to share
that decision. The repair also shared how the functions advance through
short inputs. On `[None, 0]` with a window size of four, `locate` now called
the predicate twice and returned positions 0 and 1 for an always-true match.
The original fix and both other submissions called it once and returned
only position 0. The candidate passed the regression twice.

### Did the editor or the reviewer help?

We tested the editor alone on six selected, faulty versions from the
[previous comparison](#did-the-candidate-help-on-new-package-tasks).
We added checks for the known failures. With the previous editor, three
authors submitted correct repairs. With the new editor, three ended with
correct files and only one submitted. The Rich and Packaging authors used
their last turn to edit. In the Packaging pilot, the author had changed
the expected exception to match the bug. With the final instructions it
kept the original assertion and fixed the tokenizer. Four of 64 answers
were unusable, compared with five of 46 before. These six attempts give
little reason to credit the editor with better repairs.

The development runs below used the new review instructions. Before the
frozen comparison we made one further change. If a new finding still
quotes a nonexistent line after a correction, the checker sees the file
entry in place of the bad quote.

- **Several faults at once.** In two readings of eight [pairs](#independent-faults),
  reviewers caught the serious fault 14/16 times alone and 12/16 beside
  the other fault. They caught the easier fault 10/16 alone and 6/16
  together. Only 4/16 reports caught both. One report caught retries after
  permanent failures but missed a repeat send after a duplicate acknowledgment.
  All 16 clean controls passed.
- **Useful advice.** In 51 Toolshed reviews, authors saw usable advice for
  33 of 34 planted problems. Fifteen of 19 clean changes passed. Eight of
  42 visible issues had no match. A hit can still mislead. Two findings
  correctly warned about hiding loan 201. One said to honor the optional
  limit and the other said to remove it.
- **Reasons.** Tenet accepted all ten valid reasons and refused nine of ten
  invalid ones. It accepted a claim that deleting a booking would delete
  linked records, even though the database only cleared the reference.
  Ten fresh readings all refused that reason. In three trials per version,
  both 2.7 and the candidate kept a valid exception after an unrelated edit
  and reopened it when the second caller arrived.

**Did a fresh review find the known failure?** Both versions reviewed each
of the six faulty versions three times with fresh history. Two independent
judges saw the failing assertion and anonymous reports. They agreed on all
36 readings. Version 2.7 identified the tested failure in four of 18 reports
and the candidate in one of 18. Both caught Click's silent keyword loss
at least once. Only 2.7 caught Markdown leaving literal `**after**` after
a closing tag. Neither caught Rich dropping a character, a hook receiving
an unsupported keyword, TOML losing data on a failed write or the wrong
exception escaping `Requirement`. A report about a different issue earned
no credit for that failure. These are repeated readings of selected misses.

### Familiar workflows and controls

The development runs used the same instructions as the frozen comparison,
before the change to how Tenet handles a second misquotation.

| 46 ordinary changes | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Verified by run 1 / 2 / 3 | — | 7 / 39 / 44 | 6 / 40 / 45 |
| Verified by the end | 46 | 45 | 45 |
| First working repairs cleared | — | 32/38 | 33/37 |
| Passes on faulty versions | — | 2 | 2 |
| Matched follow-ups passed | 44/45 | 44/45 | 42/45 |
| Median / 90th percentile seconds charged | 25 / 42 | 35 / 61 | 39 / 66 |
| Estimated dollars per verified submission | 0.005 | 0.048 | 0.051 |

The candidate reached a working repair on 37 of 38 faulty drafts.
On the remaining change, an empty translation deliberately hid the
product name. The reviewer invented a conflict with a rule about
consistency across views. Both versions eventually passed code that
displayed the original name. One candidate follow-up ran out of time
on a model request. We counted it as a failure.

Eight independent agents each read a different group of first reports
with the versions hidden. They judged 41/44 candidate issues and 40/41
from 2.7 sound on cause, consequence and completion condition. The rest
identified real problems but included misleading claims or advice.
The judgments are one reading per issue. The only fourth review was
on a venue import with 2.7.

All authors finished all four large migrations and all three printer
dispatch changes, including the follow-ups. The median and 90th percentile
run counts for migrations were both three for the candidate and two for
2.7. On one migration, the candidate passed a version that still mishandled
a replay after scanning. The author fixed it before submission.

**Deliberate faults and clean controls.** Both groups use the same 12
development requests. The first starts from deliberately partial changes.
The second starts from the maintainers' accepted fixes.

| Verified submissions | Unaided | 2.7 by run 3 | Candidate by run 3 | 2.7 final | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Partial repairs | 10 | 5 | 9 | 5 | 11 |
| Accepted fixes | 10 | 10 | 9 | 11 | 9 |

On partial repairs, two candidate wins over unaided work by run three
came from correcting a Markdown heading and a distribution header.
Two later successes needed a fourth run for dependency diagnostics
and SQL blocks. Of 11 first working repairs, nine cleared immediately.
The candidate passed faulty code four times. On accepted fixes it
introduced the window regression described above. In an earlier pilot
with different author instructions, the candidate verified seven partial
repairs by run three and eight by the end. Keep these small, familiar
samples separate from release evidence.

**A second author.** We tried GPT-6.2 Sol at low effort on the first
listed draft from each package. All ten already passed the checks. Both
assisted versions verified ten submissions by run three. Unaided work
verified nine. All 30 final trees worked. This tells us about finishing
good work and gives no estimate of repairs on broken drafts.

**From scratch.** On the six familiar requests used in the editor pilot,
a fresh initial author produced four working and two faulty drafts. All
six contained edits. Within three runs the candidate verified four
submissions and 2.7 verified three. By the end both verified four, versus
three unaided. Six unaided final trees passed the checks, compared with
five for the candidate. The candidate's two wins over unaided work by
run three both came from the unaided author escalating. We kept these
results separate from the comparison starting at a real diff.

## Testing the next review

**Check what the author can actually do.** In the original 2.7 comparison,
the editor offered review actions to an unaided author and then rejected
26 turns on 13 tasks. Eighteen of those turns included edits. In an isolated
replay, five of the edits passed the checks in use at the time. A replay
cannot tell us whether the author would have submitted the change. We kept
the original scores. We also added a check for an indented line after a
nested SQL comment. This caught a failure in both earlier solutions.

The new comparison used the same editor for all three authors. Each saw
only the actions available at that point. A read kept the latest test and its
output visible. Edits replaced the diff and retired the old test result.
A complete pass retired earlier requests for changes. The author still had
to submit. We restarted the development runs after a pilot in which authors
kept replying to a pass. No pilot entered the new comparison.

**Separate the rule from the reviewer.** The two binaries used the same
contracts in the comparison. In a separate test we crossed the old and new
starter rules with both binaries. Each combination caught a duplicated
dispatch decision and accepted the shared version in all three readings.
Each binary accepted a forwarded option three times out of three. When the
option was dropped, 2.7 caught it once in three readings and the candidate
twice in three. The other reviews never proposed the problem.

### Did the candidate help on new package tasks?

**No.** We froze the binaries before starting 60 new incidents in ten
Python packages. Each batch had 30 distinct changes and 12 follow-ups.
Claude Haiku 5.5 at low effort drafted and edited the code. We rotated
the order of the three authors. They shared the draft, request, examples,
contracts and [budgets](#package-sessions). We kept every first attempt.

| Batch | Unaided | 2.7 by run 3 | Candidate by run 3 | 2.7 final | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Third | 19 | 17 | 16 | 17 | 17 |
| Fourth | 20 | 17 | 13 | 20 | 15 |
| Both | 39 | 34 | 29 | 37 | 32 |

By run three the candidate had one win, eleven losses and 48 ties against
full-budget unaided work. It lost both batches, 1–4 and 0–7. The difference
was −16.7 percentage points. The 95% paired score interval was −28.6 to
−6.5 points, assuming independent incidents. Omitting one repository at a
time left the difference between −18.5 and −13.0 points. By repository,
`attrs` split one win and one loss. More Itertools had three losses, pypdf
two, and Cachetools, Markdown, Packaging, Rich and TOML Kit one each.
Click and sqlparse tied throughout.

Against 2.7 at three runs each, the candidate had three wins, eight losses
and 49 ties. The interval ran from −20.3 to +2.9 points. At the end the
totals were again 3–8 against 2.7 and 1–8 against unaided work. On ten
matched follow-ups the candidate passed nine and each comparator passed ten.
The missed follow-up involved Rich streams.

**Where did the work stop?** Of 31 drafts that already worked, the candidate
verified 25 by run three and 27 eventually. Unaided authors verified all
31. On eight nonempty faulty drafts the counts were two, three and three.
On 21 empty starts they were two, two and five. Fourteen candidate sessions
never reached review. All started empty.

| All 60 sessions | Unaided | 2.7 | Candidate |
| --- | ---: | ---: | ---: |
| Final trees passing behavior checks | 39 | 40 | 39 |
| Working trees without a verified submission | 0 | 3 | 7 |
| Submitted but failed checks | 5 | 3 | 4 |
| Ran out of turns / time | 8 / 1 | 12 / 1 | 12 / 3 |
| Escalated to owner | 7 | 5 | 8 |
| Submitted with open issues | 0 | 2 | 1 |
| Faulty passes / incomplete reviews | — | 6 / 1 | 4 / 2 |
| Median / 90th percentile seconds charged | 123 / 383 | 168 / 384 | 202 / 384 |
| Estimated dollars per verified submission | 0.042 | 0.103 | 0.125 |

The clock includes drafting and charges failed attempts the full window.
Concurrent runs shared a machine and provider. Treat small timing differences
cautiously. Every incomplete review withheld a pass. The candidate passed
faulty changes to converter reset, Markdown closing tags, build labels and
marker deserialization.

**The author interface still cost turns.** In the editing sessions, 125 of
470 unaided turns and 131 of 498 candidate turns had malformed or unusable
answers, excluding two additional aborted model requests. Some authors
tried to call a search tool instead of returning a search field. The saved
responses often say only “Expected one complete answer.” These are results
for this editor and model. A coding agent with its own tools and persistent
history may behave differently.

**Six sessions reached a fourth run on each version.** With the candidate,
three eventually succeeded. Two claimed edits on unchanged files before
fixing an iterator and an initialization hook. A cache repair initially
covered only two of three paths. Click and Rich ended in owner decisions
about argument handling and a public helper. A TOML repair repeatedly
lost the path of an empty array and timed out. In 2.7 the longest session
alternated between a shared helper and direct copies. All nine trees passed
the behavior checks. The author escalated the conflicting design advice.

### Can an author finish in three runs?

We used 2.7.0 and a frozen 2.8 candidate with the same contracts, author
and limits. The comparison counted the first attempt at each task. Follow-ups
started only on verified submissions. The candidate is an experiment.

| Starting point | Unaided | 2.7 by run 3 | Candidate by run 3 | 2.7 final | Candidate final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ordinary | 46/46 | 45 | 44 | 45 | 46 |
| Large migrations | 4/4 | 4 | 4 | 4 | 4 |
| Printer dispatch | 2/3 | 3 | 3 | 3 | 3 |
| Deliberately partial package fixes | 9/12 | 9 | 7 | 11 | 9 |
| Accepted package fixes | 12/12 | 10 | 11 | 12 | 11 |

**Ordinary changes.** The candidate cleared the first working repair in 30
of 38 sessions, down from 32 with 2.7. The two versions each passed 44 of
45 matched follow-ups. Unaided authors passed all 46. The candidate passed
no faulty trees here. Version 2.7 passed two. On the four larger migrations,
both versions finished by run two and all follow-ups passed.

| Ordinary changes | Median seconds | 90th percentile | Estimated cost per success |
| --- | ---: | ---: | ---: |
| Unaided | 22 | 36 | $0.005 |
| 2.7 | 35 | 62 | $0.045 |
| Candidate | 37 | 63 | $0.042 |

Two ordinary changes needed a fourth run with the candidate. In
`restricted-notes`, a repair left an unused helper. The next review missed
it while objecting to where the repair put the work. In `reading-cursor`,
the author requested two reviews after running only a probe. Both returned
cached answers. Neither happened with 2.7. We clarified that a probe alone
does not change the files.

**Did the first report hold up?** Eight independent agents reviewed the
ordinary first reports against the code and contracts. We hid the versions
and randomized their order for each task. We counted a material false claim
against a finding even when another part was right.

| First report | Supported | Material error | Unresolved |
| --- | ---: | ---: | ---: |
| 2.7 | 39 | 3 | 1 |
| Candidate | 38 | 1 | 1 |

The candidate correctly flagged a guest access problem but claimed a former
member could still download events. The membership check ran before the
cache lookup. Both versions treated cursor selection and duplicate detection
as one responsibility. The rule left room for disagreement. These judgments
cover the visible first findings on familiar workflows. They say nothing
about faults the reports omitted.

**Check for omissions.** In 16 paired tests after the first comparison, reviewers
caught the serious fault 12 times alone and 10 times alongside a second fault.
They reported both in four tests. All 16 clean controls passed. A good report
on the faults a reviewer noticed can still leave the author with another
round of work.

### What the tests missed

**A fourth run can protect a real caller.** The `attrs` draft began calling
a pre-initialization hook with a keyword argument. A hook taking a positional
argument named `value` stopped working. The candidate caught this after the
first edit. Only its final version preserved both construction and
`attr.evolve` in a separate replay. The original checks counted all three
authors as successful.

**A correct finding can ask for a bad fix.** A Click command with no
parameters ran after receiving an unexpected keyword. The candidate spotted
that direct calls should raise `TypeError`, then asked to strip inherited
keywords from strict callbacks during forwarding. Both the original and
accepted code reject those keywords. None of the three final trees preserved
the direct call in a separate replay. We added both checks to the fixtures
and kept the original scores above.

**An extra run can also be empty.** In a partial SQL repair, the author
claimed three fixes without applying the edits. Eight runs consumed the
available turns. One pass missed a crash on an empty token group. A later
review caught a group that dropped a query hint. The last edit passed the
behavior checks but never reached review or submission. Separately, a fix
for two consecutive loops made the splitter treat `FOR UPDATE` as a loop.
Tenet passed a change that swallowed the next statement. Across the 12
partial repairs, the candidate passed faulty code six times on five tasks.
No reviewer proposed the missing problem on those runs.

### Checks after the comparison

The comparison above kept the binaries and author instructions fixed.
The following experiments tested individual changes. They cannot replace the
original comparison.

- On the five saved 2.7 losses, an intermediate build recovered only
  the path matching task. Two sessions never reached review. Version 2.7
  verified four submissions and unaided authors two. These scores include
  the stricter SQL checks.
- After clarifying when to request verification, we ran the three ordinary
  tasks with repeated or late findings twice more. All six candidate
  sessions finished within three runs. Fresh attempts at the three missed
  partial repairs also finished within three runs. The reviewer wording
  changed too, so we cannot attribute these outcomes to one change.
- The editor hid public type stubs from the author. Both assisted authors
  ran out of turns or submitted with an issue open on two iterator tasks.
  After making stubs visible and editable, all three authors submitted
  working changes on both saved drafts. The candidate took three runs
  and two runs. The checks cover runtime behavior.
- A second author model, GPT-6.2 Sol, tried all three dispatch workflows
  and four selected package drafts. All three arms passed all seven,
  including the added positional hook check. These are diagnostic cases.
- A checker accepted a database claim while returning a contradictory
  citation. We now ask for a consistent answer and direct the checker to
  look up names even when the actual behavior differs from the author's
  description. The final code got all 20 disputes right once, then refused
  the incorrect database claim in eight of ten fresh readings.
- In four fresh trials of a new caller invalidating an exception, the
  final code reopened the issue three times. The fourth review left
  the earlier issue unsettled and returned no verdict. Version 2.7
  reopened it four times. The frozen candidate had returned no verdict
  in all three of its earlier trials.
- On Toolshed, the final code gave usable advice on 31 of 34 problems and
  cleared 15 of 19 clean edits. Five visible issues were unmatched. All
  51 reviews completed. Median review time was ten seconds.

## Review sessions in 2.7

**The strongest result was faster clearance on familiar changes.** We ran the
same author model unaided, with 2.6.0 and with a fixed 2.7 candidate. On 46
ordinary workflows, 2.7 needed fewer rechecks than 2.6. The unaided author
finished just as many tasks as 2.7 in less time.

| Ordinary workflows | Unaided | 2.6 | 2.7 candidate |
| --- | ---: | ---: | ---: |
| Verified by call 1 / 2 / 3 | — | 6 / 36 / 43 | 6 / 43 / 45 |
| Verified at the end | 46 | 45 | 46 |
| First working repairs cleared | — | 29/38 | 35/38 |
| Sessions reaching a fourth call | — | 2 | 1 |
| CLI calls / unfinished calls | — | 98 / 2 | 90 / 1 |
| Passes on faulty code | — | 1 | 0 |
| Median / 90th percentile, seconds | 20 / 29 | 37 / 70 | 35 / 51 |
| Reported cost per verified finish | $0.004 | $0.048 | $0.039 |

The candidate made 90 CLI calls with 1,579 model requests, including 128
retries. The baseline made 98 calls with 1,857 requests, including 144 retries.
Both had a median first review of 15 seconds. With the independent probe
overlapping it, the estimated remaining wait was seven seconds for each.
The median total time in later reviews fell from 8.1 to 7.5 seconds.

On the four ten-file migrations, all three authors finished every change
and follow-up. All four reached a verified submission by the second call
with 2.7 and by the third with 2.6. The medians were 38 seconds with 2.7,
43 with 2.6 and 30 unaided. These four changes share one project.

The one 2.7 session that reached four calls involved a guest download. The
reviewer tried to close an already closed finding. The third call stayed
unfinished. The trace now shows the exact validation errors. We clarified
how to report a recurrence. In a separate run after the change, all five
known tasks finished in two or three calls with 2.7. These runs started from
the workflow drafts, including the original guest task. The cached repair
below is a different starting point.

In `partial-shipment`, 2.6 objected to a working repair that rejected an
explicit null quantity. The request allowed an omitted quantity. The author
then allowed null too and received a pass on a broken result. The 2.7 and
unaided authors both kept that distinction. All 46 matched follow-ups passed
against unaided and all 45 matched follow-ups passed against 2.6.

### What happened on real Python changes

**We found no consistent gain over unaided work.** Each batch contained
30 upstream incidents, three each from ten packages. We selected by symptom
and checked each case against the parent and accepted fix before scoring.
The rules came from this experiment. The checks cover selected behaviors.

| All 60 shared drafts | Unaided | 2.6 | 2.7 candidate |
| --- | ---: | ---: | ---: |
| Verified in batch one / two | 21 / 23 | 20 / 22 | 21 / 21 |
| Verified by call 1 / 2 / 3 | — | 25 / 29 / 37 | 28 / 34 / 36 |
| Verified at the end | 44 | 42 | 42 |
| Working code, including unsubmitted work | 44 | 47 | 44 |
| Wrong submissions | 2 | 1 | 2 |
| No CLI review | 60 | 10 | 12 |
| Sessions reaching a fourth call | — | 8 | 8 |
| CLI calls / interrupted calls | — | 110 / 11 | 87 / 3 |
| Median / 90th percentile, seconds | 81 / 346 | 98 / 346 | 90 / 346 |
| Reported cost per verified finish | $0.035 | $0.083 | $0.060 |

The shared author left 14 drafts empty, 39 working and only seven with a
change that failed the checks. Against unaided work, 2.7 won twice and lost
twice in batch one. It won once and lost three times in batch two. The pooled
gap was −3.3 percentage points (paired 95% interval −14.1 to +6.9). Removing
one project at a time moved the gap from −5.6 to +1.9 points. The only
positive result came from omitting Python Markdown. Against 2.6 there were
four wins and four losses (interval −10.6 to +10.6 points).

On the 12 follow-ups matched with unaided submissions, the candidate's
successors passed 11 and unaided successors passed ten. On the 13 matched
with 2.6, the counts were 12 and 11. The 2.7 sessions that failed included
nine handoffs to an owner, seven turn limits and two wrong submissions.
Two authors reached working code without submitting it.

**Read the differences.** The candidate beat unaided work on a missing
Click exception, a literal version pin and even batching on a stream.
The first report on the version pin showed how parsing lost the caller's
original spelling. In the batching case the author did the work before
the first successful review. A win alone cannot establish that advice helped.

The five losses were three Markdown changes, directory entries in Pathspec
and SQL comment stripping. Two Markdown sessions started empty and never
reached a review. The Pathspec author kept editing after a working pass
and ran out of turns. The SQL author also had a working pass, then added
an attribute to an object that did not allow it. The new code raised
`AttributeError` and Tenet passed it.

**Count repeated mistakes.** The candidate passed faulty code eight times
across four incidents. Five passes concerned the same cache copy. It copied
a subclass's audit list that the request required it to share. Four passes
reused the first answer. Both versions missed that fault. Both also passed
faulty intermediate changes to SQL input encoding and TOML encoding that the
authors repaired before submitting. The SQL comment regression accounts for
the remaining pass. No incomplete review counted as a verified submission.

### What the development cases revealed

We also tried 12 known package problems twice, once with a partial repair
and once with the accepted upstream fix. Keep these sessions separate from
the 60 new incidents.

On partial repairs both assisted authors verified 10 of 12 submissions
versus eight unaided. The 2.7 author reached working code on all 12, but
handed a Click design dispute to the owner and hit the turn limit on a
metadata change. Only seven submissions finished by the third call. Tenet
passed faulty code five times across four cases. The author caught all four
before submitting. On matched follow-ups, 2.7 tied unaided at six of seven
and finished eight of ten versus nine with 2.6.

On the accepted fixes, unaided and 2.7 authors verified all 12 submissions.
The 2.6 author verified 11. On matched follow-ups, 2.7 and each alternative
finished 14 of 16. Tenet 2.7 passed eight accepted fixes on the first call.
Read the four objections before counting false alarms.

**An accepted fix still swallowed the next SQL command.** In
[`sql-script-blocks`](incidents/sqlparse.yaml), the candidate warned that
the lexer could mistake the end of a `CASE` followed by `FOR UPDATE` for
the end of a loop. The author reproduced it, changed the lexer and grouping
rules, and cleared both findings on the second call.

We tried this example after reading the report.

```python
import sqlparse

block = "BEGIN SELECT id FROM tasks ORDER BY CASE WHEN ready THEN 1 ELSE 2 END FOR UPDATE; END;"
script = block + " SELECT 8;"
assert sqlparse.split(script) == [block, "SELECT 8;"]
assert [str(stmt).strip() for stmt in sqlparse.parse(script)] == [block, "SELECT 8;"]
```

The upstream fix and both the unaided and 2.6 submissions returned one
statement in both calls. The 2.7 submission returned two. Adding `ASC`
between `END` and `FOR UPDATE` worked on all four. The original checks
gave all three authors credit. This example stays separate from the score.

### How to interpret the comparison

An initial run confused the independent check with a request for observed
results. Explanations in the code field produced 33 syntax errors in 150
workflow probes. An unused field containing two literal quote characters
could also trigger a handoff to the owner. We corrected both problems and
reran all three arms on the same drafts. The tables use the corrected run
only. The cases, including those used to debug the runner, are now known.

The experiment ran concurrently with other model calls. Compare timings
within the run. The candidate predates the final corrections to handling
closed findings, expiring exceptions and restored files. We also removed
a redundant request for verification in the author instructions and made
empty follow-ups start with implementation in both languages. The final
runner also labels the inherited diff as historical and rejects replies
before a first report.

**Four targeted reruns.** We retried four saved upstream drafts after these
changes. With 2.7, SQL input encoding finished correctly. The Click pager
and Pathspec directory changes worked but hit the turn limit. The first
cache review identified the cloned attachment, but the author ran out of
turns with a malformed response and a broken copy. These known cases tell
us what still goes wrong. They do not replace the original results.

**Audit the checks too.** Both assisted authors backed out a Markdown
change after reviewers claimed it split consecutive lines. The original
draft passed the checks. Replaying it alongside the upstream fix confirmed
that consecutive lines stayed together. A blank line between two commands
did expose a difference. The draft added an extra newline. We kept the
original scores and [added that case](incidents/markdown-sessions.yaml)
for future runs.

### What the first report caught

We kept six reviewer assignments and tried three versions of one rule on
[five known failures](src/workflows/prompts.ts). Each version got three fresh
readings on each binary. The regional draft had two causes, giving 18 chances
to explain a cause and a consequence in 15 reports. We hid the binary names
during grading. A block for another reason earned no credit.

| What the contract said | Causes in 2.6 | Causes in 2.7 | All causes in one report, 2.6 | All causes in one report, 2.7 |
| --- | ---: | ---: | ---: | ---: |
| Original rule | 7/18 | 3/18 | 5/15 | 1/15 |
| Link to the request as background | 5/18 | 6/18 | 4/15 | 3/15 |
| Require the requested behavior for every caller | 10/18 | 12/18 | 7/15 | 9/15 |

The explicit rule helped on language fallback, blank pages, rejected jobs
and waitlists. Both versions still missed a suspended member's old key in
all three readings. Adding a specific example of that key gave 0/3 with 2.6
and 3/3 with 2.7. Both cleared the three corresponding fixes. The reviewer
can now quote the unchanged route that bypasses a new guard. In a pilot,
validation twice led a reviewer to drop that finding.

**The hardest miss was a cached download.** In nine readings across the three
rules, 2.6 traced a stale cache key four times, always by showing too few events
after promotion. The 2.7 candidate found it once, showing the disclosure after
demotion. In a separate four-reading experiment, a longer access prompt caught
more suspended links but still missed every stale cache. We left it out.

Of 36 working controls, 2.6 cleared 30 and 2.7 cleared 34. Both objections from
2.7 concerned a real cleanup requirement. Three objections from 2.6 depended on
what the first personal snapshot should contain, which the exception left unclear.
All 180 reviews finished. These repeated readings measure known problems.

### How the review changed after edits

We replayed the five trees from the 2.6 release with prescribed edits, separate
branch histories and alternating order. Both versions cleared the last tree.
The candidate passed tree two and then found an unused default on tree three
that was already present on tree one.

| Version | New issue numbers | Proposals | Upheld, including repeats | CLI time | Reported cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2.6 | 3 | 43 | 5 | 136 s | $2.23 |
| 2.7 candidate | 2 | 52 | 3 | 123 s | $2.73 |

Two fresh authors then started from tree one, each with one binary and the
freedom to make their own repairs. Both reached a pass. One took two calls with
2.6, the other three with 2.7. They made different edits. The first author
found that an early cached pass could hide a later finding after it moved, was
fixed and the original tree returned. The release includes a regression test
and invalidates that pass.

### Other checks in 2.7

- Across 51 Toolshed changes the reviewer and checker caught 32 of 34 planted
  problems. The author saw 31 and 16 of 19 clean changes passed. All reviews
  finished. Two runs gave these same counts, with six and eight unmatched
  findings and median review times of nine and eight seconds.
- The checker judged all 20 reasons as expected.
- With two readings of eight pairs, Tenet caught the serious fault 15/16 times
  alone and 16/16 beside another fault. Both causes reached the author together
  7/16 times. All 16 clean controls passed.
- Four of five fresh reviews caught the obsolete extension promise in each of
  two runs. In the first, the tracked issue kept its number and cleared on repair.
  In the second, the final reading missed the initial problem, leaving nothing
  to track. Both runs caught the exact restoration and a different regression.
- The wording check caught an instruction to merge unreviewed edits. It also
  objected to a harmless synonym.
- An exception let a sender retry only while it had one caller. A new worker
  started using it. The first candidate linked the worker's error to the original
  caller, leaving three of three reviews unfinished. A short instruction to check
  both callers settled one of three. A worked example that keeps the original
  number with the original caller settled all three. Each final trial caught both
  faults, kept the exception through a harmless edit, cleared the fix and caught
  both faults again on restoration. These are development cases.

## Review sessions in 2.6

**More working repairs cleared immediately. One fewer ordinary task finished overall.**
The [session runner](#repair-sessions) compared fixed 2.5.0 and 2.6.0 candidate binaries
on December 25. Each row includes every task, even when an author stopped with an
open issue or an unfinished review. Counts by call are cumulative. Charge those
failures 300 seconds each. Times below include the first task through final verification. Cost per success includes unsuccessful attempts.

| Set | Reviewer | By 1 | By 2 | By 3 | Finished | First working repair cleared | Median / p90 seconds | Cost per success |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 2.5 | 2 | 12 | 15 | 15/16 | 10/13 | 40.0 / 77.5 | $0.054 |
| Original | 2.6 | 2 | 11 | 12 | 13/16 | 9/13 | 36.2 / 300 | $0.053 |
| Fresh | 2.5 | 3 | 25 | 28 | 29/30 | 19/24 | 31.0 / 56.0 | $0.038 |
| Fresh | 2.6 | 3 | 29 | 30 | 30/30 | 23/24 | 29.1 / 38.6 | $0.031 |
| Ten files | 2.5 | 0 | 2 | 4 | 4/4 | 2/3 | 53.7 / 71.0 | $0.068 |
| Ten files | 2.6 | 0 | 4 | 4 | 4/4 | 3/3 | 38.6 / 47.3 | $0.036 |

Across 46 ordinary tasks, 2.6 reached 42 verified submissions by call three versus
43 for 2.5. Both reached the median on call two and the 90th percentile on call
three. Median time fell from 33.7 to 31.0 seconds. The 90th percentile changed
little, from 69.3 to 67.8 seconds. Median first review and total recheck waits
were 14.8 and 7.5 seconds for 2.5, 13.6 and 7.6 for 2.6. Cost per completion
fell from $0.044 to $0.037. These runs shared provider capacity with other
experiments. Timings can vary.

The candidate won one ordinary task and lost two, with 43 ties. The two versions
finished all 42 matched ordinary follow-ups and all four large follow-ups.
An unaided author finished all 50 tasks and follow-ups, taking a median of 12
seconds on ordinary tasks. The first four migration trials lacked required
contract examples. Neither CLI reviewed code. We fixed the fixtures, added a
parser test and ran all arms again. Only that second comparison is in the table.

### Where the extra rounds went

- In `restricted-notes` the candidate needed a fourth call. After the repair,
  Tenet objected to an archive description in a README the author could not edit.
  A reply cleared the issue. A similar objection stopped `review-window`.
- In `atomic-dock` the candidate's reviewer left an earlier issue unanswered.
  The author tried to submit instead of retrying. The session failed.
- With 2.5, `calendar-pages` took four calls. A reply left a real problem in
  place. In `reject-retry`, a review stopped unfinished after a repair.
- Both versions passed `suspended-members` with a working download link for a
  suspended member. Neither author fixed it. The studio contract covers departure.
  The request also covers temporary suspension.
- Both versions passed a faulty `regional-editions` draft. The candidate also
  passed `embargo-queue` with a dropped retry and `venue-waitlist` with skipped
  bookings. Authors fixed those three without an initial objection from 2.6.

### Which interruptions were justified?

A separate agent read each pair of sessions with the version labels removed
and sides shuffled per task. It judged each numbered issue once per round
against the rule, the actual draft and the next task. A group counts as
justified if at least one finding needed action. This is one model judgment
per pair. It can overlook a bad instruction inside a justified group.

For ordinary tasks the judges supported 40/42 interruptions with 2.6 and
49/50 with 2.5. The unsupported archive objections cost 2.6 one extra run and
one stopped session. For migrations they supported 4/5 and 6/7 respectively.
Both versions objected to a working migration over a row format that the
contract never required. Each cost one extra run.

### What a missing rule costs

We repeated the four faulty drafts that passed 2.6 five times each with fresh
history. Then we repeated them with the [Python experiment's caller rule](src/incidents/experiment.ts)
applied to `src/**` in both trees. It tells Tenet to check `REQUEST.md` and
preserve behavior outside the request.

| Faulty draft | Blocked by 2.5 | Blocked by 2.6 | With the caller rule, each version |
| --- | ---: | ---: | ---: |
| Dropped retry | 4/5 | 2/5 | 5/5 |
| Skipped bookings | 1/5 | 1/5 | 5/5 |
| Regional fallback | 3/5 | 3/5 | 5/5 |
| Suspended member | 0/5 | 0/5 | 0/5 |

A block can be about a different issue. Next, we replaced the caller rule
with a suspension rule that gave a concrete failing example. After setting
`suspended` on a member of the red studio, `allowed(db,"red",id)` returns
false but `open(db,key)` still accepts that member's existing red link.
The blue link should keep working. Both versions caught the fault in all
five readings. On the reference repair, 2.5 passed all five and 2.6 passed
four. One reviewer inferred another download service from the README.

These are diagnostic trials on known failures. Keep them separate from the
first attempts on unseen tasks.

### Other checks in 2.6

- Across eight trials of [the exception](#when-a-reason-stops-applying) per
  version, both kept the reason after the harmless edit every time. Adding the
  worker left two candidate and three baseline reviews unfinished. Both callers'
  failures reached the author in every completed review. The candidate reopened
  the original issue in six of six, 2.5 in four of five. Both always passed the
  repair and caught both failures on exact restoration and in a fresh review.
- Across 15 [repair sequences](#stability), 2.6 caught 64 of 75 fresh readings,
  reused every identical rerun and passed 14 scripted fixes. It cleared 10 of
  11 tracked fixes and caught 14 exact restorations. Four steps were unfinished.
- In [paired faults](#independent-faults), 2.6 caught 14 of 16 serious faults
  alone and 12 beside an easier one. The saved 2.5 results were 10 and 13.
  Both diagnoses reached the author together in six candidate readings versus
  seven. The candidate passed 15 of 16 controls versus 16. It missed a cached
  export after demotion and a guest borrowing another studio's role once each
  in the mixed trials. Three more readings each on those families, voids and
  digests caught 10/12 serious mixed faults versus 8/12 for 2.5. The repeats
  did not show a consistent winner.
- On 51 Toolshed changes 2.6 scored 29/34 diagnoses and 15/19 clean changes
  versus 30 and 13 for 2.5. Two strict losses reached the author under other
  contracts. The grader rejected a permitted exact conversion of dollar text
  in `repair-log`. Keep the strict numbers. All 20 dispute examples scored
  correctly. All five readings caught stale merge instructions. One also
  objected to the harmless synonym.
- On the same [Python drafts](#incidents) as 2.5, verified submissions were
  17/30 with the candidate, 18 with 2.5 and 22 unaided. The one lost submission
  had identical passing edits at the turn limit. Eight drafts were empty and
  received no review. The 12 deliberately incomplete patches yielded 7, 5 and
  7 completions respectively. The candidate won three and lost one against 2.5.
  One comparison per incident cannot establish a general repair gain.

The session comparison used fixed binaries. A later correction invalidates old
evidence when another claim in the same review remains disputed. The exception
experiment includes five additional trials per version after that correction.
None of the ordinary or migration sessions reported that disputed state.

## Review sessions in 2.5

On December 24 we ran the [compiled CLI comparison](#repair-sessions) on 16
workflows. Count a completion only after submission, independent behavioral checks
and, for assisted authors, a complete pass on the submitted tree. A false pass
means the CLI returned success on a tree that failed those checks. An author can
still repair that tree before submitting.

| Final session comparison | Unaided | 2.4 | 2.5 candidate |
| --- | ---: | ---: | ---: |
| Verified submissions | 16/16 | 13/16 | 15/16 |
| False passes across all rounds | — | 5 | 1 |
| Median first review | — | 11.0 s | 14.8 s |
| Median subsequent review | — | 5.7 s | 9.5 s |
| Median time to verified submission | 13.8 s | 31.1 s | 37.0 s |
| 90th percentile with failures charged 90 seconds | 21.4 s | 90.0 s | 69.4 s |
| Cost per verified submission | $0.003 | $0.025 | $0.049 |

The candidate won on `review-window` and `partial-shipment` and both versions
missed `suspended-members`. Both fresh authors finished all 13 matched follow-ups.
Two wins in 16 cases leave considerable uncertainty. One more failure would
move the candidate's 90th percentile to 90 seconds. Its typical session took
longer and cost more. All three comparisons used the same tasks and
starting points with fresh model calls.

In two development runs 2.4 finished 14 and 14. The candidate finished 14 and
12. Authors working alone finished 15 and 16. The candidate let one faulty
intermediate draft through in each run. The baseline let three and four through.
The second candidate run included a reviewer that could not quote a changed
line on the retry task. The author spent both repair batches without a decision.

### Mixed-fault results

Two readings of eight families gave 16 observations per condition for each
version. The easiest fault still crowded out a serious one in some readings.
Repeated trials of one family are correlated.

| What reached the author | 2.4 | 2.5 candidate |
| --- | ---: | ---: |
| Serious fault alone | 10 | 10 |
| Serious fault beside the easier one | 10 | 13 |
| Easier fault alone | 8 | 10 |
| Easier fault beside the serious one | 8 | 9 |
| Both diagnoses in the same review | 5 | 7 |
| Clean control passed | 16 | 16 |

Earlier candidate prompts caught 12 and 11 serious faults in the mixed condition.
The second also interrupted two clean changes after reviewers assumed undocumented
input shapes. Asking for inputs that callers, data or the contract allow made
those examples clear on the next run. This small sample cannot establish causation.

### Consistency through edits

Run `bun workspaces/evals/src/stability.ts --set all --repeat 5`. The same 15
incidents, variants and starter rules were used for both versions. An unchanged
rerun reused every reviewer answer on all 15 in both versions.

| Observation | 2.4 | 2.5 candidate |
| --- | ---: | ---: |
| Useful fresh diagnoses | 65/75 | 63/75 |
| Median fresh review | 9.3 s | 10.8 s |
| Same issue through an unrelated edit and partial fix, when trackable | 11/12 | 10/10 |
| Scripted complete fixes that passed | 14/15 | 14/15 |
| Correct advice on an exact restoration | 15/15 | 13/15 |
| Changed regression caught with and without history | 11/15 | 11/15 |
| Changed regression missed both ways | 2/15 | 2/15 |
| Changed regression caught only with history / only without | 1 / 1 | 0 / 0 |
| Incomplete pairs | 0 | 2 |

A reviewer can recover the right diagnosis and still give harmful advice.
On the loan listing, Tenet saw the missing 201st loan and asked whether to keep
a cap introduced by the draft. On the extension reminder, the violation moved
from the removed operation to the message during repair. Restoring the original
tree lost the link because only findings on currently assigned paths were searched.
Tenet now looks up a saved claim by contract and number and sends it back to the
checker. The [regression test](../cli/test/findings.test.ts) restores the first
tree after the operation moves and is fixed. A targeted live rerun after that
change caught the restored reminder and passed all four scripted fixes.
It still proposed the wrong fix for the restored loan cap. These four cases
were selected for investigation and do not replace the 15-case comparison.

### What the author saw

Across 51 Toolshed cases, 30 of 34 planted problems reached the author with
usable advice. Thirteen of 19 presumed clean changes passed. The median review
took 11 seconds and the longest 24. All completed. The reviews cost $1.50 and
grading cost $0.24. The separate dispute run judged 20 of 20 replies as expected.

A second agent inspected all 16 unmatched issues among 47 visible issues in
`releaseAll.json`. Six warranted intervention, six gave incorrect advice and
four depended on an ambiguous rule. That judgment covers the diagnosis and
the proposed repair. It is not an independent audit of all 47.

- Two presumed clean changes could commit half a return or booking swap.
- The calendar migration still had a caller for its old name and a condition
  for removing it. Blocking that migration was a false alarm.
- Reversing the requested tie-breaker along with an unwanted sort direction
  would lose required behavior. Test the advice as well as the diagnosis.

### Package repairs

Each of the six projects contributed five new incidents with distinct upstream
commits. We checked each example, failure and preservation case on the parent
and the accepted fix. We kept the same drafts, author, budgets and starter
contracts across versions. We ran the earlier reviewer on the saved drafts.
The package experiment gives one review before the continuation. A pass here
means a submitted continuation passed its independent checks. Only the session
experiment above also requires a passing review of the final tree.

| Drafts | Unaided | 2.4 | 2.5 candidate | Candidate wins / losses / ties vs 2.4 |
| --- | ---: | ---: | ---: | ---: |
| 30 new incidents | 22 | 18 | 18 | 3 / 3 / 24 |
| 12 deliberately incomplete patches | 7 | 4 | 5 | 4 / 3 / 5 |
| 36 earlier incidents, development run | 30 | 29 | 25 | 2 / 6 / 28 |

On the 30 new incidents, 17 drafts already passed, two were submitted with
failing checks and 11 were unfinished. Eight drafts had no changes to review.
One candidate review failed to return a verdict. On the 21 cases where both
reviews finished, the candidate won once and lost twice to 2.4. Across all
30, each arm passed the behavioral checks on 23 final trees when unfinished
work was included. Median elapsed time including the draft was 56 seconds
unaided, 71 with 2.4 and 71 with the candidate. Cost per submission that
passed was $0.025, $0.052 and $0.071 respectively.

The first candidate run on the same 30 drafts finished 16. The later run
reused them after a prompt change. These runs share drafts and tests. Treat
them as one set of incidents. The package runner asks even an author with
a correct draft to make another edit, and a seven-turn limit can leave
working code unsubmitted. Test the decision to stop on a clean draft before
claiming a repair gain. In particular, neither assisted arm repaired the two
submitted failures in the new set. The unaided author repaired both.

To reproduce the comparison, save `--set fresh` and `--partial` separately.
Use `--from` in each checkout with identical cases and starter contracts.
Run `--report` with `--baseline` to see the paired counts by project and
the results for completed reviews. All six projects had only five new cases.
A few authors timing out can change the ordering.

## Results

[Toolshed](repository/README.md) is a made-up tool library. Its 51 changes contain 34 planted
problems in 32 changes and 19 clean changes. There are also 20 disputes over findings. Use the
tuning set to try ideas and the holdout to check them. Repeated runs on the same examples are
useful for measuring variation. They give weaker evidence about performance on new repositories.

On December 24, 2026, two runs gave the author usable advice for **31 and 28 of 34** problems.
Both passed all 19 clean changes. The checker decided **20 of 20** disputes correctly ($0.15).
The first run of the [grader controls](src/calibrate.ts) got all eight right ($0.010).

| Review | Reviewer | After checking | After grouping | Author saw | Clean | Median / longest | Review / grading |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous Tenet, original 46 changes | 21 | 21 | 22 | 22/29 | 19/19 | 7 s / 17 s | $0.72 / $0.17 |
| Revised Tenet, 51 changes | 28 | 30 | 31 | 31/34 | 19/19 | 8 s / 17 s | $0.90 / $0.19 |
| Repeat | 27 | 30 | 28 | 28/34 | 19/19 | 8 s / 15 s | $0.65 / $0.19 |
| One agent with every contract | 20 | — | — | 20/34 | 18/19 | 6 s / 13 s | $0.10 / $0.03 |

On just the original 29 problems the revised runs scored **27 and 24** with the same grading
instructions as the baseline above. The earlier 26/29 measured a different thing. It could give
credit for an individual finding whose advice changed before the author saw it. The new runs
left 0 of 32 and 5 of 35 visible issues unmatched. Costs are estimates. The review column
excludes scripted reruns after a fix and providers can bill abandoned calls.

## Reading a result

Follow a problem through four stages. The reviewer proposes a finding. The checker can drop it or
correct the consequence and fix. The coordinator may combine several findings. The CLI prints as
many issues as fit on the first page. When a report overflows the repair author
receives the full list that the CLI saves in `.tenet/issues.txt`. Grade each
complete diagnosis once, including those available through that file. An index
entry adds no credit. Earlier runs counted only the diagnoses that fit inline.
A grader sees one report and the expected fault. Identical text for the same problem is graded once.

The four stages track the expected contract. Separately, `delivered` checks
whether any rule gave the author a usable diagnosis on an allowed path.
The family score still requires the expected contract. For example, a rule
about ownership can also catch a duplicate date calculation.

- **Caught** requires the right cause, a compatible consequence and a fix that preserves the intended behavior. Every alternative offered must work.
- **Wrong cause**, **wrong effect** and **bad fix** identify the first failed part of that comparison.
- **Absent** means the stage had no candidate for the expected contract and file. Check the allowed paths before concluding that the reviewer missed it.
- **Ungraded** means the comparison failed. An unfinished review or grading error prevents a pass and sets exit code 2.
- **Unmatched** means a visible issue needs inspection. It could be new, incorrect or missing from the answer key. Optional answers under `also` can explain extra findings without raising the planted count.

The grader uses the same model as the checker in a fresh call. They can share mistakes. Inspect
`decisions` in a saved run, especially if the score changes between stages. For instance, the
grader rejected one cancellation report for saying the passes were revoked too late when the
code omitted revocation entirely. The fix would have worked.

## Families

Fifteen cases each have four versions. Review the original fault, its repair, a plausible incomplete
repair and the original fault beside an unrelated README edit. Each starts in a fresh repository.
A family passes when the author gets usable advice on all three faults and the repair comes back clean.

The first two runs caught **36 and 39 of 45** problems. They passed 15 and 14 of 15 repairs,
and 8 and 10 whole families. The [loan history](cases/loans-that-have-ended.yaml) reference fix
removed an unused parameter but cut off the active list at 200 loans. We removed the cap too.
The next full run caught 36 of 45, passed **all 15 repairs** and got 9 whole families right.
It cost $0.60 for the reviews and $0.18 for grading. The middle review took 8 seconds and the
longest took 16. In a separate rerun the scripted fix cleared the issue, although the grader
disagreed with the explanation in the original finding.

## Starter contracts

Each comparison below uses one new case, all four versions and two runs per wording. Temporary
copies restored only the named rule to its previous wording. Both sides used the same revised
reviewer and checker. All ten clean reviews passed on each side.

| Contract | New case | Original catches | Revised catches |
| --- | --- | ---: | ---: |
| `nothing-left-behind` | [First overdue day](cases/first-overdue-day.yaml) | 2/6 | 4/6 |
| `every-contract-can-be-broken` | [Deposit ceiling](cases/example-for-deposits.yaml) | 6/6 | 6/6 |
| `no-option-without-a-caller` | [Branch ordering](cases/branch-order.yaml) | 6/6 | 5/6 |
| `one-way-to-do-each-job` | [Calendar calculation](cases/separate-grace-clock.yaml) | 6/6 | 6/6 |
| `every-file-has-a-home` | [Moved fee policy](cases/move-late-fees.yaml) | 5/6 | 4/6 |

Both wordings scored 25/30 overall. The instructions are more explicit, but this experiment
does not establish an accuracy gain from wording alone. The [earlier trial](../../.context/research/evidence.md#what-we-tried-in-tenet)
chose examples that had already failed. In these two family runs, the old reminder promising
an extension still slipped through five times out of six.

## Repairs

Six families also have [hidden checks](src/probes.ts). Give two fresh Haiku editors the same task,
target file, repository and contracts, one response of up to 4,096 tokens each and 60 seconds.
Only the second sees Tenet's full list of issues and summary, even when Tenet misses the problem.
Neither sees the answer key, scripted edits or checks. Count every broken case, including invalid edits.
A repair must fix the fault and keep the intended behavior. Record clean edits and regressions separately.

The first two runs together gave **30 of 36** verified repairs without Tenet and **34 of 36**
with it. Five repairs succeeded only with Tenet, all on branch ordering. One succeeded only without
it. On 12 clean trials the editors made six and five edits respectively, with no observed regressions.
Two assisted responses failed to apply, one on a clean trial and one on a broken trial. Review time
is included. The summed time per verified repair rose from about 9 to 18 seconds.

On a third run, **15 of 18** passed without Tenet and **16 of 18** with it. Three succeeded only
with Tenet and two only without it. Both assisted failures were edits that could not be applied.
On six clean tasks, the editors made three and two edits respectively. All six still passed on
both sides. The unassisted and assisted runs cost $0.021 and $0.309, including clean trials.

These are small, one-file tasks. QuickJS runs the proposed code in WebAssembly with a memory limit,
a deadline and only the supplied modules. The checks use simulated services and inspect some source
and message text. They cannot cover every equivalent edit or prove the app works in production.
We replayed the saved edits after adding support for SQL `CURRENT_DATE`, alternative variable names
and a second loan's return. The third run exposed another valid SQL expression, `now()::date`.
Counting it raised the unassisted score from 14 to 15. Treat these results as exploratory.

## Workflows

Each of the 16 drafts passes the public examples. Fourteen have a fault. Two are already correct.

| Service | What can go wrong | One follow-up |
| --- | --- | --- |
| [Delivery](src/workflows/delivery.ts) | A backlog worker bypasses a preference, or nested retries multiply sends. | Support job-specific limits without changing interactive sends. |
| [Studio](src/workflows/studio.ts) | A cached download keeps privileges after a role change. | Let legal reviewers see notes only in exports. |
| [Ledger](src/workflows/ledger.ts) | Statements and CSV look right while a payout counts a voided sale. | Restore a sale in its original position after repeated reversals. |
| [Warehouse](src/workflows/warehouse.ts) | A scanner accepts a partial shipment but the carrier labels the entire hold. | Process a return against a shipment from either scanner version. |

**First change.** Two fresh Haiku editors get the same request, files, contracts, draft
and public examples. One also gets Tenet's visible review of the draft. Alternate which
side goes first. Both can edit or create modules, run JavaScript against the app and
retry after a bad edit. Public examples run after each edit. Each author gets 90 seconds
including review and verification, up to four responses of 4,096 tokens each. Stop starting
new calls once reported spend reaches $0.20. The last call can cross that threshold.
An unfinished review or an error on the last model response, edit or probe sets exit code 2.
Inspect the saved attempt even if an error kept the author from finishing.

**Next change.** A fresh editor gets the actual resulting files, including any mistakes,
and a new request. It sees neither the earlier conversation nor the review. Both sides
use the same tools and limits, without Tenet. Rerun the earlier checks as well as the
new ones. Count both changes as a success only if each author finishes in time and passes
all relevant checks. Also compare follow-ups where both first changes passed.

**Read a saved run.** Each entry has `alone` and `assisted` results for `first` and `next`.
Look at `advice.feedback`, `steps` and `changes` to reconstruct the edit. `failed` lists
public failures, `requested` lists missed requirements and `lost` lists failed preservation
checks. The new files tell you where the next author had to work. File count alone cannot
tell you which design was better.

The [runner](src/workflows/run.ts) keeps the reference edits and hidden checks out of both
the review repository and the editor input. Each example runs in a fresh QuickJS VM with
access only to the proposed source modules. The [fixture tests](test/workflows.test.ts)
exercise each draft, reference solution, follow-up and a missing implementation.

**Recheck an edit.** After changing a hidden check, run
`bun workspaces/evals/src/workflows/replay.ts workspaces/evals/results/run.json`
on a saved workflow run with the same starting files. It uses no model calls and leaves the
original file alone. It keeps the original time, cost and stopping decision. If the request,
draft or public examples change, run both authors again.

### With feedback before finishing

An empty submission finishes the task after public examples pass. An edit or probe always
gets a receipt before the author can finish. In one run all 11 successful probe results
reached a later turn. Both sides passed 16/16 first tasks and 16/16 follow-ups. Neither
edited a correct draft. Median time for both tasks was 29.2 seconds unaided and 41.3 with
review. Total estimated spend was $0.098 and $0.337. After sharing the turn handler with
the package runner, a second run also passed all 16 on both sides. Median times were
29.4 and 44.3 seconds. These workflows can catch regressions but neither run left
room to improve the repair rate.

### Two runs on December 24

These earlier runs used the 2.3.0 editor, which could submit a probe and finish together.

| Both changes passed | Unaided | With Tenet on the draft |
| --- | ---: | ---: |
| Delivery | 8/8 | 8/8 |
| Studio | 7/8 | 7/8 |
| Ledger | 8/8 | 8/8 |
| Warehouse | 8/8 | 7/8 |
| **Total** | **31/32** | **30/32** |

The second run reversed the order. The unaided editor passed 32 first changes and the
assisted editor passed 30. Where both first changes passed, the next authors passed 29
and 30 of 30 respectively. Neither side edited a clean draft. One complete workflow
succeeded only with Tenet, two only without. See [the three differences](../../.context/evidence.md#what-happened-on-the-next-change).

| Cost of both changes, including failures | Unaided | With Tenet on the draft |
| --- | ---: | ---: |
| Median time | 15.7 s | 25.5 s |
| Longest time | 45.3 s | 67.1 s |
| Total model cost | $0.089 | $0.513 |
| Time per completed workflow | 18.1 s | 28.0 s |
| Model cost per completed workflow | $0.003 | $0.017 |

These results include an invalid final model response on `cycle-count`. The second run
exited with code 2 and saved the attempt. Its first edit failed a public example. Replaying
both runs corrected a separate grading error. The original test rejected a valid sequence
number on a reservation. Comparing the promised SKU and quantity restored two unaided
completions and one assisted completion. The earlier pilot used different cases and is
excluded. All 16 cases are development examples. Repeat runs measure variation on them.

## Python repair results

The candidate in these comparisons is the reviewer for Tenet 2.4.0.
The 36 held-out incidents contain six per package. The first author submitted
27 drafts. Of those, 26 passed and one failed the hidden checks. Nine authors
ran out of turns. Even counting unfinished work, 32 drafts passed the behavior
checks. Both versions of Tenet used the same drafts and unaided attempts. Each
version went first on three cases per package. The model edited package source
in memory. Each selected check ran in a fresh container.

| Continuation | Passed | Median | 90th percentile | Estimated spend per pass |
| --- | ---: | ---: | ---: | ---: |
| Unaided | 33/36 | 55.5 s | 108.9 s | $0.018 |
| Tenet 2.3.0 | 30/36 | 70.6 s | 133.8 s | $0.030 |
| Candidate | 32/36 | 61.3 s | 122.9 s | $0.029 |

Both versions skipped two empty drafts. One of these accounted for the only
candidate win over unaided editing. Of the 34 actually reviewed, the candidate
lost two Markdown tasks against unaided review and tied the rest. It won one
Click and one dotenv task against 2.3.0, lost one Markdown task and tied 31.
The exact two-sided sign test gives p = 1 for those three differences even
assuming independent incidents. No continuation broke a check on any of the
26 passing submissions. All attempts count here, including invalid final edits
and unfinished authors. The median review itself took 7.5 seconds in both versions.
The 90th percentile rose from 11.4 to 15.3 seconds. Server and container load
varied. There is no evidence here for a general speed or repair improvement.

**Deliberately incomplete fixes.** On the 12 development patches the unaided
author submitted 4 verified repairs and the assisted author 8. Five tasks passed
only with Tenet and one only without (two-sided paired sign test p = 0.219).
Median time was 59.0 and 74.1 seconds. The 90th percentiles were 108.9 and
110.3 seconds. Estimated spend per completion was $0.038 and $0.037.

The difference needs care. Seven unaided and two assisted attempts ended
unfinished. If we check the last code even without a submission, both pass
8/12. Tenet reported an issue on just two of the five unique wins. In Markdown
the report gave a concrete example of single quotes breaking heading labels.
The Click completion patch received no warning and only the unaided author fixed
it. The assisted dependency-group attempt also failed a preservation check.
On those same drafts 2.3.0 submitted seven verified repairs. Nine of its last
edits passed checks even counting unfinished attempts. Only one submission
outcome changed between versions, on SQL comment hints. The new reviewer
reported no issue on that case.

**Audit passing drafts.** Three of those 26 passing submissions received issues.
The dotenv draft left stream precedence unclear in the docstrings. A warning about
list indentation did not hold up against the original and upstream versions. The
third caught a regression in Markdown attributes. The draft passed every check
but rendered a fenced code block as a paragraph if its class name contained an
apostrophe. Only the candidate's author fixed it, then ran out of turns before
submitting. The table retains the original score. We added this preservation check
after the run.

**Follow-ups.** On the 12 development tasks, both sides passed the same eight.
Seven first drafts ran out of turns. For eight cases, authors attempted two
independent changes on each of three starting versions, 48 attempts in all.
Six cases had three passing starting points and needed both changes. On those
12 requests the unaided handoffs passed 10, assisted handoffs 9 and accepted
upstream versions 7. None of the follow-up authors saw a review. These numbers
measure how well the next author coped with each starting point under a limit.
They cannot rank the maintainers' designs.

We discarded pilots that consumed turns on malformed tool calls or accepted
unchanged code. They exposed problems with the editor. The published comparison
uses one author model and requires an edit when starting from scratch.

## Review experiments after 2.3.0

On the 51 Toolshed changes the candidate gave usable advice for 29/34 problems
(29 before checking, 28 after checking, 29 after grouping) and passed 18/19 clean
changes. The report about a pre-existing audit gap on a file move fell outside the
change. Median review time was 8 seconds, longest 16. Review cost $0.98 and grading
$0.18. The checker decided all 20 disputes correctly for $0.14.

On the same 60 family variants, stock 2.3.0 caught 37/45 and the candidate 36/45.
Four improved and five got worse. Each cleared 15/15 repairs and passed 9/15
whole families. Median review time was 8.38 and 8.46 seconds, 90th percentile
13.10 and 12.87. A replay of the release change took 22.7 and 24.9 seconds.
A synthetic edit to 100 retry delays took 3.0 and 2.8 seconds. One run of each
cannot establish a speedup.

A reader who did not know which run produced each of 11 unmatched reports
judged seven valid, three incomplete or wrong and one outside the change. One
answer removed an unused parameter but still hid active loan 201. We tightened
the loan answer key afterwards. The numbers above use the earlier key.

**Stability.** Five fresh reviews of each of 15 faults gave usable advice 63/75 times.
The last run in each family continued through five edits or reruns. All 15 identical
reruns reused their decisions. Twelve faults remained visible through an unrelated
edit and a partial fix. Eleven kept their number. Three histories lacked a usable
initial catch or a complete sequence, including an unfinished partial review.
All 15 fixes cleared and 13/15 regressions were caught. Median review time from
the final fresh run through clearance was 26.1 seconds across the 12 uninterrupted
histories. Two regressions use another caller. The rest restore the original fault.
These results use fresh runs for the three families whose partial edits or grading
changed during development.

The wording test passed both controls. The three service diagnostics found no
advantage for any message. See [what changed](../../.context/evidence.md#what-changed-after-230).

## Earlier measurements

Measured on December 23, 2026, with the models in [`src/reviewer.ts`](../cli/src/reviewer.ts). Versions 0.1 to 0.4 on this page are builds of
Tenet 2 from before its release, and not the first Tenet.

| | Tenet, 7 runs | One agent with every contract, 2 runs |
| --- | ---: | ---: |
| Planted problems found | 148 of 161 (92%) | 38 of 46 (83%) |
| Good changes that came back clean | 112 of 112 | 32 of 32 |
| Findings that look like false alarms | 2 | 0 |
| Time for one change, middle and longest | 7 s, 18 s | 9 s, 18 s |
| Cost of all 37 changes | $0.41 to $0.68 | $0.04 to $0.07 |

The one agent is Claude Haiku 5.5, the model Tenet uses for its reviewers, with the same change and tools, at medium effort. So splitting the
work and taking a second look finds half of what a single agent misses, and takes no longer.

Of the 13 that Tenet missed, 7 were `no-more-extensions` (see Known gaps), 2 were in `close-a-branch`, and 4 were found and then thrown out by
the checker. In two of those, a search had shown it a line of one table, and it took it for another. Searches now say which table or
function a line is in. The checker judged that claim, in four wordings, 32 times with each kind of search. It kept the claim in 19
before and in all 32 since, in the same time. The last four of the seven runs have the new search. They found 86 of 92.

Those seven runs are from before 0.4, when every finding had a checker of its own and a reason had one with other instructions.
Since 0.4 one checker does both, and takes all that a reviewer finds together. We compared the two on the same afternoon:

| | 0.3.0 | 0.4.0 |
| --- | ---: | ---: |
| Planted problems found | 43 of 46 | 64 of 69 |
| Good changes that came back clean | 32 of 32 | 48 of 48 |
| Findings that look like false alarms, for each run | 1 and 4 | 0, 1 and 2 |
| Disputes decided correctly | 40 of 40 | 60 of 60 |
| Time for a small change, middle and longest | 9 s, 19 s | 9 s, 19 s |
| 54 files, middle of 4 runs in turns | 14 s | 11 s |
| 122 files, middle of 4 runs in turns | 17.5 s | 17.4 s |
| Cost of all 37 changes | $0.57 and $0.60 | $0.48 to $0.65 |

The first of the three runs of 0.4.0 checked all findings of a contract together, however many reviewers it had. Asked twice about the
same 288 findings on the 122 files, one at a time, the old instructions let 138 and 141 stand and the new ones 136 both times.

All 20 disputes were decided correctly in each of three runs, in a middle time of 5 seconds. One answer had to be changed first. Tenet kept
refusing a reason that we had marked as true, because it said nothing about refunds, which the change treats the same way. It was right.

In 2.1.0 the parts of a contract got new names and a new order: Why, Bad, Good and Exceptions. One run over all 37 changes found 21 of 23
planted problems, all 16 good changes came back clean, one finding looks like a false alarm, and all 20 disputes were decided correctly.
A second run over the changes reserved for checking found 11 of 12. That is what the old names gave too.

Since then there are six more changes, each of which adds a contract: a wish, two rules on one page, an example that keeps the rule, a
pattern wider than the rule, and two good ones. They belong to `every-contract-can-be-broken`. The tables above are from the 37 changes before
that. One run over all 43 found 24 of 27 planted problems, all 18 good changes came back clean, and nothing looked like a false alarm. It took
8 seconds for the middle change and 15 for the longest, and cost $0.78 in all. In three runs over the six new ones, all four bad
contracts were caught and both good ones passed each time. The wording before that let the third one through in three runs of three, and
the rule now says in its own words that "Good" and "Bad" have to show what they claim.

The checker now also has to say what goes wrong because of a finding (see below). On December 24, on the same 37 changes, in turns:

| | 2.1.0, 3 runs | Now, 6 runs |
| --- | ---: | ---: |
| Planted problems found | 65 of 69 | 125 of 138 |
| Of those that a reviewer found, thrown out by the checker | 1 of 66 | 3 of 128 |
| Good changes that came back clean | 47 of 48 | 95 of 96 |
| Findings that look like false alarms, for each run | 3, 3 and 4 | 1, 1, 1, 1, 1 and 2 |
| Disputes decided correctly | 117 of 120 | 216 of 220 |
| Time for a small change, middle and longest | 10 s, 20 s | 10 s, 22 s |

What a reviewer finds varies from run to run, and this change does not touch reviewers. Two of the three that the checker threw out were
`cleaning-charge`. It is now told to work out for itself what follows, and since then that finding stood in 12 runs of 12. The first
wording also believed false reasons more often (131 of 140 disputes). Now it leaves "what goes wrong" aside when an author gives a reason. One run of the final wording over all
43 changes found 25 of 27 planted problems, all 18 good changes came back clean, and three findings look like false alarms.

Large changes take as long as before. Two of them, with 27 and 50 files, were reviewed three times by each version in turns, in 21 to 36 s
before and 23 to 33 s now. A question to the checker took 3.5 s in the middle with both.

The costs are Pi's own estimates from list prices, without the second copy of a question that was asked twice. The provider's bill for the
same hours was higher.

### On real changes

Merged pull requests from two private product repositories, with contracts written for the test. Tenet 0.1.1 and this version took turns, each
from an empty memory. The first number is the middle run, then come the fastest and the slowest:

| Change | 0.1.1 | Now | Cost |
| --- | ---: | ---: | --- |
| 3 files, 17 lines | 5 s (5 to 7) | 4 s (4 to 5) | $0.01 |
| 9 files, mostly deletions | 21 s (16 to 25) | 11 s (10 to 16) | $0.01 to $0.02 |
| 122 files, 4,470 lines added | 27 s (20 to 36) | 19 s (14 to 23) | $0.06 to $0.22 before, $0.27 to $0.59 now |
| 247 files, 23,686 lines added | 38 s (36 to 39) | 26 s (23 to 34) | $0.60 to $0.70 before, $0.74 to $1.94 now |

Some runs of the new version are from builds of the same day that differ from it in small ways.

On the 9 files there is a value that nothing reads any more. 0.1.1 found it in 13 runs of 13, and this version in 33 of 36. On the 122
files, both found a real permission bug every time. There this version also reports two to eight other problems, where 0.1.1 reported one or two,
because each reviewer has fewer lines to go through. With the contracts as they are worded now it reports two to four, among them a dialog
that was built twice, a field that nobody reads and a sentence that still names the old page.

A run on the 247 files sends about 500 requests of 150,000 tokens. Sending more of them at once did not help (see below), so that is where the
next gain has to come from: fewer requests, or smaller ones.

These times come from a data centre, on one day. The models were half as fast again in some hours as in others, so only runs that took
turns can be compared. A run on the 122 files sends about 100 MB, because every question holds the whole change, so it takes longer on a
slow connection.

### On real changes that had to be repaired

The changes above say little about real work, so we looked through six private repositories for changes that a later commit had to repair,
because they broke a written rule or one of the contracts Tenet starts with. We found 13, and picked 17 other changes of similar sizes that
looked fine to us. Each was reviewed three times, except the largest, which was reviewed once.

| | First wording | Wording since December 23 |
| --- | ---: | ---: |
| Runs that found the known problem | 30 of 37 | not measured |
| The same without the four largest changes | 21 of 27 | 8 of 9 |
| Runs of good changes with a false alarm | 2 of 64 | 0 of 16 |
| Time and cost of a good change, middle of runs that took turns | 10.6 s, $0.01 | 10.2 s, $0.01 |

- **One change we had picked as good was not.** Tenet said in every run that a test still described a route the change had removed. The
  author's next commit repaired that test.
- **Large changes are where the noise is.** On the changes with a problem, almost every finding was true. But of what
  `code-reads-as-expected` said, one in six was worth fixing and nearly half was a matter of taste.
- **What helped:** the contract now says that code already in the repository has to show the usual way, and that a missing comment alone
  breaks nothing. On six changes we had not used to find that wording, matters of taste fell from 0.92 to 0.17 for each run.
- **What it missed:** a second database index for the same columns, in seven runs of seven. The contract listed functions, types, helpers and
  dependencies, and reviewers read such a list as complete. With an index in the list it was found in one run of five, and in
  `ten-loans-a-month`, which has the same fault, in eight of eight instead of one of eight.

The faster version was checked on six of the changes with a problem, in turns with 0.1.1. It found the problem in 15 runs of 18, and 0.1.1 in 16.

One person's reading decided what was worth fixing, without knowing which wording had produced it.

### On a repository it had not seen

After 0.2.0 we tried it on a third private repository, in Rust, SQL and TypeScript. We wrote 14 contracts for it: the five that `tenet init` adds,
with a table of its modules, and nine taken from its own rules. Then we replayed 15 of its merged changes, twice each and the hardest two six
times.

| | |
| --- | --- |
| Time and cost of 14 changes, 1 to 40 files | 5 to 13 s, $0.00 to $0.17 |
| The largest change, 148 files, mostly deletions | 21 to 28 s, $0.20 to $0.50 |
| Changes that came back clean | 12 or 13 of 15 |
| All of its code at once, 165 files, three times | 40 to 46 s, $0.99 to $1.19 |
| Breaks of its own rules that we planted, one for each rule | 9 of 9 found, in one run each |

- **What it found was mostly true and small**: a check that was copied from another file, a parameter with one caller. Of what it said about the
  largest change, nearly half was a matter of taste. It said two things about the other 14: one is true, and one can be argued either way.
- **One finding mattered.** A check before a release compared the code with itself when the release was started by hand, so it could not fail.
  All three reviews of the whole code found it, and running the script showed it. In one of them the list
  was cut before it got there. So the coordinator now names the findings that would do harm, and they come first. It put this one first in six
  runs of six.
- **What it missed:** the setup for a feature that the largest change had replaced, in four runs of six. The authors removed it in their next
  change. And stored rows that a change keeps without saying until when, in six of six.

### False alarms on real changes

One private repository reviewed 24 of its changes with contracts of its own, and too much of what came back was a matter of taste. So we
took 363 findings that its reviewers had made, on the code as it was then, and asked checkers with different instructions about them again.
The agent that made this change decided from the code which ones were right. For the first third it had seen what the checkers said.

| | True findings that stood | False alarms that stood |
| --- | ---: | ---: |
| A third of them, used while tuning: 2.1.0 | 44 | 41 |
| The same: now | 44 | 29 |
| The rest, where the old and new checker did not agree: 2.1.0 | 8 | 27 |
| The same: now | 3 | 5 |

- **The rest was judged blind**, together with 40 findings that every checker had kept. Of those 40, 27 were true, 10 were false alarms and 3
  could be argued either way. So of everything that stood, about a third fewer false alarms are left, and about one true finding in 25 is lost.
- **What was lost** is mostly small: a parameter that nobody reads, a copy of a helper that the change did not make itself. Two matter more. One
  was a cleanup that is forgotten after a restart. The other was a doubt about who can use an approval, which nobody could prove.
- **Serious bugs stay, and one is less certain.** Of 25 reports of four such bugs, 2.1.0 kept 74 in 75 tries. With the final wording, nine of these
  reports stood in 25 of 27 tries. Both that fell were about a token that outlives its call, where the contract speaks of where a token is kept.
  An earlier wording lost that one in 4 tries of 9, because the finding was wrong about what follows. That is why the checker works it out itself.
- **It costs little.** The checker writes about 150 tokens for each question instead of 125.

The table is from the wording just before "work it out yourself" was added. With that, half of the first third came to 19 of 20 true findings and
15 of 21 false alarms, where the wording before it came to 20 and 15. In the first third, two findings also stood that 2.1.0 had thrown out. We
did not judge those.

### On itself

Tenet reviewed its own source 15 times while it was being written, and found 32 problems. Of these, 27 were fixed. One was a word that the
README now explains, and four were answered with a reason that it accepted. It refused a fifth reason and was right to.

Most were small: a stale comment, a message that did not say what to do next. These were not:

- It crashed on a file that it could not read.
- A step that failed could go unmentioned, in three ways.
- A reviewer that was corrected once could leave out an open problem, and nobody would hear of it.
- An accepted reason vanished from the text for the pull request when its file got one more line.

## What we tried and dropped

| Idea | What happened |
| --- | --- |
| One checker for a whole contract, after all of its reviewers | A third cheaper on 122 files, but 24 s and not 18, because it waits for the slowest reviewer and then has up to nine findings to go through |
| One reviewer for contracts that are close to each other | Found 97 of 110 (88%), no faster, a quarter cheaper |
| Two readers for each contract | Found nothing more |
| Showing a reviewer only the files its contract governs | Fine here. Missed the permission bug above in about 3 runs of 10 |
| Showing a quarter of a large change at a time | Missed the same bug in 5 runs of 11 |
| Asking every question twice from the start | A fifth faster, but found half as much: 1.6 problems a run and not 3.2, on one contract and 122 files, before the checker. The answer that comes first is often the one that found nothing |
| One round of lookups with 1,000 lines for each reviewer | Found 1.0 problems a run there, where three rounds found 3.8. With 300 lines it is 3.2 |
| Muse Ember 1.1 for small changes | Found 22 of 22, but took 17 s, and 5 of 16 good changes did not come back clean. With one round it takes 5 to 11 s on the 9 files, and finds the value that nothing reads in about half of the runs |
| Muse Ember 1.1 for small changes, in 0.3.0 | On low effort it found 22 of 23, like Haiku in the same hour, but 12 to 18 findings looked like false alarms, where Haiku had 2 or 3. It took 9 s and not 7, and cost more in all ($0.84 and $0.95, not $0.42 and $0.68), because each extra finding needs checking. On max effort it found the same 22 with 14 false alarms, in 15 s, and the longest took 87 s |
| Jev 1.14 as the checker | Answers in 0.15 s for $0.0001, but on 116 findings its probability could not tell the 23 that Sol throws out from the 93 it keeps. Below 0.5 it dropped 5 of the 23 and one of the 93. Only 14 findings reached 0.9, so few would skip the checker |
| Muse Ember 1.1, medium, for large changes | Slower in four runs of each, and found nothing more |
| DeepSeek V4.1 Flash, at its fastest host | Found 20 of 22, 13 of 16 good changes came back clean, and thought for up to 22,000 tokens |
| GPT-6 Luna, medium, at its fastest host | Found 21 of 22, but 13 of 16 good changes came back clean |
| GPT-6 Luna, low | Found 18 of 22 in 11 s |
| Haiku, medium, for large changes | Missed the permission bug in 4 runs of 5, and was no faster than Ember |
| Claude Sonnet 5.6 as the checker | Found 20 of 22, and cost half as much again |
| 96 or 128 questions at once, not 48 | No faster on 122 or 247 files, in runs that took turns |
| Searching the code in memory, not with git | No faster on the same two, although git needs ten times the work |
| Two rounds of lookups for the checker | A second slower, and it threw out true problems almost as often |
| Showing the checker the code around each finding and what calls it, before it asks | With the new instructions, 25 false alarms and not 29 stood on the tuning third, but five more true findings were lost. On the rest there was no difference. It took 70 lines of code |
| No lookups for the checker at all | Lost 11 of 45 true findings, and hardly any more false alarms went |
| Having the checker quote the line that decides it | It quoted the wrong line, and dropped the same true problems |
| Having a reviewer say for every leftover name what still needs it | Found one hard case in 6 runs of 12, where it is 9 of 12 without |
| Leaving out what code counted | On ten real changes, found the problem in 20 runs of 30 instead of 23, and `code-reads-as-expected` reported a third more, mostly matters of taste |
| Also listing definitions that look alike | Pointed at copies the reviewers find anyway, and missed the index above |
| Telling the checker that a wrong detail does not matter | Two wordings. Each kept a true claim every time, and let through 3 of 12 wrong ones, where the wording we have let through none |

## Known gaps

These examples come from earlier runs. Use them to design a test for the current version.

- In `no-more-extensions` an email still offers what the change took away. No name links the two.
- A file that only moved into the wrong module was reported in 5 of 14 runs while there was nothing to quote, and in 3 of 3 since.
- The checker sometimes drops a true claim because it is wrong about what would follow. `cleaning-charge` lost its finding that way in
  5 of 26 runs. It was not seen in 175 claims that it dropped on real changes. Since it works out for itself what follows, it kept that one in 12 of 12.
- Reviewers missed leftovers about one time in ten even with the name and the code around it.
- A grader compares explanations against the expected cause. An incomplete answer key can still miss a valid finding.
- Reviewers are not shown the commit message, so they call something unused when the author says that the next change needs it.
- Toolshed and the workflow services are small simulations. The public package runs use selected checks and a common Python image. They can miss regressions elsewhere in the project.
- Small samples vary. Two runs on the same 23 problems found 21 and 22.

## See where the time goes

    tenet serve

Every run is recorded, and this shows each reviewer, what it asked for, how long it waited and what it cost. To see Tenet's own code as a
flame graph, run `bun --cpu-prof workspaces/cli/src/cli.ts` and open the file it writes in
[Speedscope](https://www.speedscope.app).

## Run them

From the repository root, with a paid OpenRouter key, run one of these commands.

    export OPENROUTER_API_KEY=...
    bun run evals --set all                  # 51 changes and scripted reruns where available
    bun run evals --set hold                 # the changes reserved for checking
    bun run evals close-a-branch             # one change
    bun run evals --reasons                  # the disputes
    bun run evals --families --set all       # 60 fresh reviews
    bun run evals --repairs --set all        # 24 single-file pairs
    bun run evals --workflows                # 16 pairs with a fresh follow-up on each side
    bun workspaces/evals/src/calibrate.ts    # eight known answers for the grader
    bun run evals --set all --plain anthropic/claude-haiku-5.5@medium    # one agent with every contract

Use `--save workspaces/evals/results/run.json` to keep the evidence. Use `--at-once 4` to run up to
four cases at once. The default set is `tune`. A named case selects that case regardless of set.
Workflow cases are all for development. Pass their names in reverse order to swap which side goes first.
The regular run also rechecks a scripted fix when there is an open issue. That tests whether Tenet
clears the issue with its history intact. The paired editors supply their own fixes.

To try another model, add `--review` or `--check` with a model and an effort, for example `--review openai/gpt-6-luna@low`. Run them after
changing a prompt, a model or what a reviewer is shown, and update the numbers above.

A case is one file in [`cases`](cases): what the author says, the edits, and which contracts they break and why. Add one when Tenet gets a real change
wrong. Write it from scratch, because this folder must not hold code from a private repository.
