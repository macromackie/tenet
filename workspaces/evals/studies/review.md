# Finishing a pull request

December 30, 2026

**The assisted author fixed more drafts on the first try. Most repairs
happened before review.** On the first run both authors verified ten
repairs in common. Tenet was faster by more than 5% on two, close on one
and slower by more than 5% on seven. The median paired delay was 4.0s.
The median wait after overlapping tests was 5.1s across all twelve.

## What we ran

Each [review case](../README.md#review-a-pull-request) has a draft and a
correction from one public PR. We applied the Python source changes to their parent.
Click and Markdown use rebased drafts to exclude unrelated changes. Four
PRs came from [c-CRAB](https://github.com/c-CRAB-Benchmark/dataset/tree/856dfa3102b8996d168c4f195217b7603e1d1bc6)
and one from [SWE-CARE](https://huggingface.co/datasets/inclusionAI/SWE-CARE/tree/3b3a625ef26bd497a3a13485c0dc9ece537f24d0).
Seven revisit tasks in earlier studies. These are selected defects. They
cannot tell us how often ordinary PRs need help.

We wrote the checks and one contract per package after reading the
review. Each fixture cites the earlier code or docs behind its rule.
An author using Tenet sees its title and can open it. Reviewers see the
full rule. We left out the generic `callers` contract. The authors
share the task, public example, tools and time limit.

We used Sol High with the 2.9.2 binary and the shorter skill in this
change. We timed from handoff through verification. Each group ran up to
three pairs at once, with groups overlapping. Authors ran back to back,
alternating who went first. The repeat reversed that order.

- Group A covered attrs, Click, Humanize, more-itertools, Markdown and Rich.
- Group B covered mypy, NetworkX, packaging, PyPDF2, SQLGlot and Telegram.

## First submissions

The table preserves the original requests. Each cell gives verified
submissions, median and p90 time with failures charged 300s, and spending.

| Starting point | Unaided | With Tenet | Tenet slower when both verified |
| --- | --- | --- | --- |
| Draft | 10/12 · 44.7s · 300s · $1.40 | 12/12 · 45.9s · 64.6s · $1.84 | 8/10 |
| Draft, reversed | 11/12 · 45.1s · 77.7s · $1.45 | 12/12 · 38.6s · 67.2s · $1.95 | 6/11 |
| Correction | 12/12 · 33.9s · 65.6s · $1.93 | 12/12 · 24.5s · 56.8s · $1.24 | 7/12 |
| Correction, reversed | 12/12 · 20.4s · 76.9s · $1.39 | 12/12 · 34.8s · 74.1s · $1.47 | 9/12 |

The first assisted run took one review on ten drafts and two on the
other two. On
[Rich](../incidents/rich-review.yaml) the unaided author exposed a field
the record's representation hid. On [Markdown](../incidents/markdown-review.yaml)
a postprocessor lost access to the document. The assisted author solved
both before receiving any feedback. Rich repeated in the other order.
Both unaided first submissions printed the ticket's PIN. One correction recovered Rich,
leaving the first run at 11/12 unaided and 12/12 with Tenet.
In reverse order both reached 12/12 after correction. Median paired
delay on shared first successes was 2.4s and median review wait was 4.1s.
All 24 original draft sessions with Tenet reached review after an edit.
On every one the author's first reviewed patch already passed the
independent checks. None of the extra verified repairs followed a finding.

## What the checks missed

We reviewed each untouched draft and correction twice in fresh checkouts
with the same compiled CLI and package rule. Each round flagged seven
drafts. Six drew findings both times. Humanize drew one only on the first
run and Rich only on the second. The PyPDF2 finding concerned stream
ownership, while the hidden check targeted path handling. A finding
alone counts neither as a matching diagnosis nor as a repair.

Three upstream corrections passed the checks and still drew findings.
We reproduced each reported behavior independently in the Python sandbox.

| Correction | Extra check | Result |
| --- | --- | --- |
| [PyPDF2](../incidents/pypdf-writer-review.yaml) | Write to an open `BytesIO` inside a `PdfWriter` context. | The writer closes the caller's stream. |
| [Humanize](../incidents/humanize-review.yaml) | Compare 0.6 seconds as a number and as a `timedelta`, requesting milliseconds. | One reports a second, the other 600 milliseconds. |
| [SQLGlot](../incidents/sqlglot-types-review.yaml) | Call `DataType.build("INT").is_type("INT(")`. | The parent raised `ParseError`. The correction returned false. |

The other nine upstream corrections drew no findings in 18 direct
reviews. On these nine, the assisted author took over 5% longer on
five first attempts and seven repeats.

SQLGlot shows why the extra check matters. On the correction the first
assisted session took four reviews. The first passed. The author's own
test failed. On the next edit Tenet caught the lost parse error. A third
review passed a broken call to `tokenize` which the author's check caught.
The fourth cleared the fix. The assisted submission restored the parse
error and the unaided submission still returned false. Both passed the
original benchmark. In the reversed trial the draft also took four
reviews. The first found a related error. The next three passed while
the author continued testing and editing.

Across both starting points and both orders, Tenet raised the SQLGlot
problem in three sessions. Those three submissions restored the parse
error. The fourth assisted submission and all four unaided submissions
returned false. By contrast both authors fixed the stream and precision
problems on all four starts per package. Keep this audit separate from
the frozen scores. We chose the extra inputs after seeing the findings.

## Clarified requests

We kept the original scores and reran both drafts and both controls in
both orders. The original Humanize request asked both functions to round.
The correction still truncated fractional seconds in `naturaldelta`.
The revised request gives that function whole seconds and `naturaltime`
fractional seconds. Markdown now explicitly asks to keep extensions
working before reset. The hidden checks stayed fixed.

Both agents verified all eight new starts. Median draft time for the
two cases was 44.1s unaided and 64.0s with Tenet. In reverse order it
was 34.9s and 43.7s. Keep the original Markdown difference out of claims
about review quality.

## Regression suite

We also reran the sixty implementation tasks with the new skill and
the same CLI, models and rules. These start from the parent. Each set
ran up to four pairs at once, with the sets overlapping. The requests
for Markdown styles and SQL time zones had been clarified since the
[earlier run](agent-time.md#helping-the-author-finish). The timing
difference between studies cannot isolate the effect of the skill.

| First submission | Unaided | With Tenet | Tenet slower when both verified |
| --- | --- | --- | --- |
| Set 19 | 29/30 · 21.4s · 76.5s · $4.89 | 28/30 · 29.1s · 76.5s · $5.45 | 24/28 |
| Set 20 | 29/30 · 20.1s · 47.7s · $2.84 | 28/30 · 29.7s · 71.0s · $3.35 | 25/27 |
| Combined | 58/60 · 20.8s · 76.5s · $7.73 | 56/60 · 29.5s · 76.5s · $8.80 | 49/55 |

Of the 55 shared successes, Tenet was over 5% faster on five, within
5% on four and over 5% slower on 46. Median paired delay was 8.8s.
The 58 sessions reaching review waited a median 8.3s after other work.
The generic `callers` rule answered last on 56 of 63 reviews. The
assisted author received at most 647 characters of skill and rules per turn.

Tenet verified 53 by run one and 56 by run two. A correction brought
the totals to 59 unaided and 57 assisted. Across 22 follow-up pairs
the unaided author completed 21 and the assisted author all 22.
Tenet took longer through follow-up on 20 of the 21 shared successes.

- Both agents ran out of turns on TOML mirror ordering with working
  code. The assisted author also spent 17 turns looking up Markdown
  list behavior and edited on the last turn without reaching review.
- The unaided author recovered a missed Boltons adapter case. The
  assisted author recovered a Markdown emphasis failure. That took
  five more reviews, including a finding about duplicate openers.
  [A later edit broke a working packaging fix](../../../.context/research/interruptions.md#did-the-new-test-undo-a-repair).
- Tenet flagged two SQLParse changes that passed the checks. A replay
  confirmed that both initial patches stopped parsing `div(price, 2)`
  as a function. The assisted author restored that behavior. The other
  finding concerned a comma after `EXTRACT`. Only the assisted submission
  exposed that comma at the top level. The upstream fix also grouped
  it, so confirm the intended scope before crediting a second repair.

## Checking the report

A separate NetworkX run measured 10,955 characters listing file paths
and 15,736 characters of diff on each side's first turn. The assisted
author also got 506 characters of skill instructions and 74 of rule
titles and paths. Both verified. This run checks the new counters and
is excluded from the comparison.

## Reproduce a direct review

Use the [session commands](../README.md#review-a-pull-request) with
`--repeat 2` for paired trials. To inspect an untouched diff separately,
run this from the repository root after certification. Each call starts
a fresh checkout. Change `task.review` to `task.after` to inspect its control.

```sh
bun -e '
import {resolve} from "node:path"
import {withDraft, changedFiles} from "./workspaces/evals/src/cases.ts"
import {review} from "./workspaces/evals/src/sessions.ts"
import {selectIncidents} from "./workspaces/evals/src/incidents/cases.ts"
import {loadSource} from "./workspaces/evals/src/incidents/environment.ts"
import {reviewCheckout} from "./workspaces/evals/src/incidents/sessions.ts"
const [task] = selectIncidents(undefined, ["rich-namedtuple-layout"], false)
const from = await loadSource(task)
const to = await loadSource(task, task.review)
const files = reviewCheckout(task, from)
const run = ({root}) => review(resolve("bin/tenet"), root, "", performance.now() + 180000, [])
const result = await withDraft(files, changedFiles({from, to}), run)
console.log(result.feedback)
if (result.unfinished.length) process.exitCode = 2'
```
