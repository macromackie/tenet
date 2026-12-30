# How well Tenet works

For a [release decision](../../.context/evaluation.md#decide-what-to-keep),
compare the candidate with the current release on the same work. Use
the same checks and limits. Record both versions, rules and skill text.

To measure Tenet’s overall benefit, compare [Sol High](src/model.ts) on
the same request twice. Both authors get the source, public examples
and tools. Only one gets the contracts, [skill](../../skills/tenet/SKILL.md)
and live CLI review.

Start with a [real pull request](#review-a-pull-request). For time from
the first edit, use [package sessions](#package-sessions). See
[scoring](#scoring) and [past results](#studies).

Run from the repository root with `OPENROUTER_API_KEY` and paid OpenRouter access.

    bun install --frozen-lockfile
    bun run build
    runs=workspaces/evals/results
    incidents=workspaces/evals/src/incidents/run.ts
    sessions=workspaces/evals/src/incidents/sessions.ts

Use a new file for each run. If access fails, the runner finishes active
trials and skips the rest. Restore access and check which cases it saved
before starting a new run. Score only complete batches.

## Review a pull request

Start Docker. Each [review case](incidents) pins a base (`before`), a
real PR draft (`review`) and a correction (`after`). Some fixes come
from the author’s next commit. A correction can be on a branch.
Try [attrs](incidents/attrs-review.yaml) first.

    bun "$incidents" --certify attrs-iterator-fields
    bun "$sessions" attrs-iterator-fields --tenet bin/tenet --save "$runs/review.json"
    bun "$sessions" attrs-iterator-fields --accepted --tenet bin/tenet --save "$runs/controls.json"

Pass more names or use `--set review` for every PR. To measure onboarding,
repeat a named comparison with `--starters` and a new output file. This
replaces the project rule with the contracts from `tenet init`. The
unaided author still sees neither.

Certification runs the example and preservation checks on all three
revisions. A hidden behavior check must fail by assertion on the draft
and pass on the correction. The parent can already satisfy that check
when the PR introduced a regression.

Both authors get the same request, example and Python source diff.
They can search tests and docs from the base. Keep later tests, review
comments and the answer hidden. Only the Tenet side gets the project
rule. The [new cases](studies/handoff.md) reuse rules from earlier
studies. Each case links to the original change.
The control starts from the correction with the same task. Count repairs
on drafts and interruptions on controls separately. Time starts at handoff.
Check whether the author edited the draft before review. Read any finding
on a passing control. The [first study](studies/review.md) found real
problems outside the checks on three upstream revisions. Its
[direct review](studies/review.md#reproduce-a-direct-review) shows what
Tenet saw before anyone edited the draft.

### Replay a previous catch

[Five pairs](studies/catches.json) preserve the exact change that drew
a finding and the repair that followed. Start Docker and run

    bun workspaces/evals/src/incidents/catches.ts --tenet bin/tenet --repeat 3 --at-once 2 --save "$runs/catches.json"

The runner checks each tree ID and runs the caller on both versions
before live review. Compare each report with `problem`. An open issue
can be about something else. Count the named problem once, then check
that the next review clears it. No author edits these trees.

A review with no applicable contract stops the author session as
`uncovered`. Count the invocation and the failed submission. A retry
can resume an interrupted review, but cannot change which files match.

## Incidents

For a change from scratch, try [sqlparse](incidents/sqlparse.yaml), where removing
comments also removed optimizer hints. First check the test. Then let
both authors try the change.

    bun "$incidents" --certify sql-query-hints
    bun "$sessions" sql-query-hints --tenet bin/tenet --save "$runs/hints.json"

[Certification](src/incidents/cases.ts) downloads pinned revisions from
GitHub and runs Python in isolated containers. It makes no model calls.
For these cases the original must pass the example and preservation checks and reproduce
the failure. The upstream fix must pass all three. Follow-ups must still
fail on that fix.

For [cases](incidents) with a `tests` field, build the [pytest image](pytest.Dockerfile)
first. These include sets 17 through 20. Both authors can read the
parent's tests and docs. The selected tests run with the public example
before editing, after edits and at verification.

    docker build -t tenet-eval-pytest:1 - < workspaces/evals/pytest.Dockerfile

### Package sessions

The [runner](src/incidents/sessions.ts) alternates who goes first.
Without a supplied diff, both start on the parent revision. They can read files,
search, edit existing Python sources and run their own checks. Neither
sees the upstream fix, hidden tests or next request.

Use case names or `--set`. Start with `tune` (12 tasks). Each numbered set
from `first` through `twentieth` has three tasks from each of ten packages.
Sets 19 and 20 use [rules from earlier releases](incidents) in
`*-outcomes.yaml`. They form the 60-task regression suite. `--set all`
selects implementation tasks. Run review drafts separately.

    bun "$incidents" --certify --set nineteenth
    bun "$sessions" --set nineteenth --tenet bin/tenet --at-once 4 --save "$runs/nineteenth.json"

For a skill change, rerun the same cases with the same binary and rules.
Use [two unseen batches](../../.context/evaluation.md#make-the-hard-cases-fair)
for a general speed claim.

### Finish the same diff

Capture a draft without Tenet through the first edit and its checks.
Both authors inherit the files, plan, reads and test history. Count empty
starts too. Time drafting separately from the two continuations.

    bun "$sessions" --capture --set tune --save "$runs/drafts.json"
    bun "$sessions" --tenet bin/tenet --drafts "$runs/drafts.json" --save "$runs/repairs.json"

To supply patches, pass `--drafts` a JSON array. Each object needs
`name`, `repo`, `before`, the exact `request` and a nonempty `changes`
map from paths under the package source root to full new file contents.
Omit `--set` to use every draft or select by case name.

Use `--partial` for [deliberately incomplete patches](partials) or
`--accepted` for upstream fixes. Keep these controls separate from
natural drafts.

### Rules from repository history

The [history cases](incidents) pair rules written from 2022 docs or tests
with later requests in six packages. The `*-history.yaml` files cite the
sources. Only the Tenet author gets the package and caller rules, which
replace the starter set.

    bun "$incidents" --certify --set history
    bun "$sessions" --tenet bin/tenet --set history --save "$runs/history.json"
    bun "$sessions" --tenet bin/tenet --set history --partial --save "$runs/history-partial.json"

The last command starts from [six partial fixes](partials/history.yaml)
that preserve existing behavior but miss the request.

## Repair sessions

These [JavaScript workflows](src/workflows/sessions.ts) start with a
supplied change. They need no Docker setup. Try `offboard` to check whether
a contractor's download links still work after they leave a studio.

    bun workspaces/evals/src/workflows/sessions.ts offboard --tenet bin/tenet --save "$runs/offboard.json"

Replace the name with `--set all` or choose `original` (16 [workflows](studies/early.md#workflows)),
`fresh` (30 edits across six services), `large` (four migrations) or
`dispatch` (three ticket printing changes).

## Scoring

Each [session](src/sessions.ts) allows 18 turns and 300 seconds. Calls stop
once reported spend reaches $1. The last call can cross that threshold.
Both authors must submit on time and pass the example, request and
preservation checks. Tenet must also clear the exact submitted tree.

- **First submission.** Count all starts. Report verified submissions,
  median and 90th percentile time through verification, and total spend.
  Charge failures 300 seconds. Count which side finished alone. Where
  both finished, compare time per task. Treat differences within 5%
  as close. Report repeats separately. `--repeat 2` reverses the order
  on the second trial.
- **Contract accuracy.** Did the rule cover the fault? Did the report
  explain it? Keep every failed check in the score. The saved
  [`falseGreen`](src/sessions.ts) flag covers two cases. Exit 0 with
  an unfinished review is an error. If the review passed and a test
  failed, check [what the rule required](../../.context/evaluation.md#compare-the-same-draft).
- **Usefulness.** Reproduce other findings separately. Did the author
  learn about the failure from the review and fix it?
- **Convergence.** Count each invocation, including replies and retries.
  Did the first working repair clear immediately? Inspect fourth runs
  and working edits that never reached submission.
- **Correction.** Package authors who submit incorrect work get one more
  attempt. They learn which behavior failed. Hidden checks stay private.
  Score both attempts together, charging 600 seconds for unresolved work.
- **Next request.** Start fresh on each verified first submission. Keep
  each side's tools and recheck earlier behavior. Count the initial spend
  once across follow-ups. An already solved request adds no time.
  A failed first request costs both time windows.

Check the diff behind each gain or loss. When Tenet flagged passing code,
did the tests miss a requirement?

### Inspect a turn

In the saved JSON, compare `steps[].turn.metrics` for both authors.
Check the largest file lists and diffs, repeated rules, failed calls and time spent
reading. Character counts include instructions, inputs and tools even
when the provider caches tokens. Check the turn after a rule request to
see what reached the author.

For Python tasks, `steps[].reopenedLines` counts nonblank lines that
returned to the excerpts after at least one turn out of view. Overlapping
excerpts count a line once per turn. The count starts fresh after each
edit or new attempt. The report names the attempt with the most returns
and when the author first edited. A return can restore useful context.
Check the other actions on that turn before calling it wasted.

Once the diff is ready, the author can send `verify` with a short probe
or `@rerun` for a saved test. Sending `verify` and `next="test"` together
starts review while the author writes a test. Neither needs another
edit. Only `finish: true` submits the work.

Compare `exampleSeconds`, `probeSeconds` and `reviewWaitSeconds` on
each step. The wait starts when concurrent work ends. Review time
includes preparing the snapshot. `cliSeconds` measures just the CLI
process. Never add the full review time to an author turn. If a
probe failed alongside a correct pass, compare its failing assertion on
the original and edited code. For a local CLI review, open `tenet serve`
to inspect each agent's initial prompt size, lookups, time and cost.

Check how long it took to get the first probe result. The report includes
earlier waits, counts turns spent only on reads or searches, and shows
how often the first probe also requested review. Compare turns used
only to start a review with saved probes rerun on edits. Inspect attempts without
a probe separately. An existing test may have answered the question.

Check how often a working handoff stayed untouched. Look for rejected
edits, uncovered files and retries after failure. Concurrent copies of
a request count separately. If Tenet needed a correction, the report
also counts reviews through that correction.

For the five longest waits, the session report shows the last successful
call, its role and rule, prompt size and what happened next. It lists
rules credited together on one issue. They may have found the same
defect or supplied different evidence. Inspect the trace before crediting
a repair to the slowest call. A finding on passing code needs a closer
look too. The checks may have missed something.

## Diagnose a miss

Start with the report the author saw. Trace a missing cause back through
grouping, checking and review. For comparisons below, set `baseline` to
a previous Tenet binary outside `bin/`.

    bun workspaces/evals/src/workflows/prompts.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --save "$runs/prompts.json"
    bun workspaces/evals/src/workflows/diagnose.ts --save "$runs/diagnosis.json"
    bun workspaces/evals/src/wording.ts

[Compare instructions](src/workflows/prompts.ts) on five failures. Then
[try hints](src/workflows/diagnose.ts) such as a file name or failing
example. Keep hints out of repair scores. The [wording test](src/wording.ts)
checks whether a contract distinguishes two similar edits.

### Independent faults

    bun workspaces/evals/src/attention.ts --repeat 2 --save "$runs/attention.json"

The [runner](src/attention.ts) tries each fault alone, both together and
neither. Does the serious problem still reach the author beside an easier one?
Use `--certify` to check the fixtures.

### Stability

    bun workspaces/evals/src/stability.ts no-more-extensions --repeat 5

[Repeat a review](src/stability.ts) with fresh history, then continue the
last run even if it missed. Check issue numbers through a harmless edit,
a partial fix and a repair. Compare restoring the old tree with introducing
a new regression. Use `--set all` instead of a name for all families.

### When a reason stops applying

    bun workspaces/evals/src/premises.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --save "$runs/premises.json"

A retry is allowed while password reset is the sole caller. Check that
the exception survives a harmless edit and expires when a worker starts
using the helper.

### Change one requirement

    bun workspaces/evals/src/contrasts.ts --baseline "$baseline" --candidate bin/tenet \
      --repeat 3 --save "$runs/contrasts.json"

[Change a requirement](src/contrasts.ts) while keeping the code fixed.
Start Docker for the Python cases. Compare each visible claim with
`expected`. Check extra claims separately.

### Single review

This [earlier comparison](src/incidents/run.ts) gives both authors
contracts and one author feedback on the shared draft. It measures the
effect of that advice. Keep it separate from complete sessions. Use
`--from` to reuse a draft and unaided result after a change. `--report` reads
saved results. `--follow` sends the next request to fresh authors on
both submissions and the upstream fix.

    bun "$incidents" sql-query-hints --save "$runs/first.json"
    bun "$incidents" --from "$runs/first.json" --save "$runs/revised.json"
    bun "$incidents" --report "$runs/revised.json" --baseline "$runs/first.json"
    bun "$incidents" --follow "$runs/revised.json" --save "$runs/next.json"

## Toolshed

[Toolshed](repository/README.md) is a simulated lending library. Use a
[named case](cases) or choose `tune` (default), `hold` or `all` with
`--set`. Add `--save` to keep the grader's decisions.

    bun run evals close-a-branch --save "$runs/branch.json"
    bun run evals --set all                  # findings and scripted fixes
    bun run evals --reasons                  # disputed findings
    bun run evals --families --set all       # faulty, fixed, partial and unrelated edits
    bun run evals --repairs --set all        # single-file repairs
    bun workspaces/evals/src/calibrate.ts    # known answers for the grader

Use `--review` or `--check` with a model and effort, such as
`--review openai/gpt-6-luna@low`. To give one agent every contract,
use `--plain anthropic/claude-haiku-5.5@medium`. For the [earlier JavaScript
comparison](studies/early.md#workflows), run `bun run evals --workflows`.

### Reading a result

Check `decisions` on a saved run. The grader and checker use the same
model and can share mistakes. A catch needs the right cause, a compatible
consequence and a sound fix. A missing candidate is **absent**. A visible
issue outside the answer key is **unmatched** and needs inspection.
An incomplete review or grading failure sets exit code 2.

Grade each diagnosis once, including issues in `.tenet/issues.txt` when
the CLI points there. The four stages follow the expected contract.
`delivered` counts help from any contract on an allowed path. See the
[original grading notes](studies/early.md#reading-a-result) for examples.

## Studies

Keep the original scores when a case or grader changes. Record the new
run separately. Save raw trials in `workspaces/evals/results/`. Publish
only examples that can be shared.

| Study | What it covers |
| --- | --- |
| [Final checks](studies/verification.md) | Running both checks together, review scope, partial repairs and reviewer comparisons |
| [Reviewing a ready diff](studies/ready.md) | Skill openings, first working repairs, combined changes and replaying previous catches |
| [Finding the right code](studies/focus.md) | Earlier caller checks, hidden follow-ups and live comparisons of evidence selection |
| [Handing off a diff](studies/handoff.md) | Fresh PRs, working changes, starter contracts and time through correction |
| [Real review drafts](studies/review.md) | Repairing a PR and checking its upstream correction |
| [Time to finish](studies/agent-time.md) | Sol High in 2.9.2 and 2.9.1, the pilot and earlier Haiku runs |
| [Feedback](studies/feedback.md) | Repeated replies, shorter reports and testing during review |
| [2.9 trials](studies/2.9-trials.md) | Three comparisons with 2.8 |
| [2.8](studies/2.8.md) | Release comparison, repairs and follow-ups |
| [2.8 trials](studies/2.8-diffs.md) | Authors starting from real diffs |
| [2.5 through 2.7](studies/2.5-2.7.md) | Clearance, missed faults and interruptions |
| [Early experiments](studies/early.md) | Toolshed, workflow and Python repairs, discarded approaches |
