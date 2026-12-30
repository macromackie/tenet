# Handing off a real diff

## What changed

Give the author a short rule title. Start review on a stable diff while
the author writes a needed test. Let a quick check run with the edit.
Leave working code alone. For a finding, reproduce the failure and check
the closest case that should still work.

We kept Tenet 2.9.2's CLI, reviewer prompts and models fixed. Each
side used Sol High with 18 turns, 300 seconds and $1 per attempt. Both
could search the base revision's tests and docs. Only the assisted side
got the [skill](../../../skills/tenet/SKILL.md), contracts and live review.

## Fresh PRs

We chose 60 upstream changes in ten Python projects. Each batch
includes 15 faulty drafts and 15 corrected revisions from different
changes. Both authors get the same start. Their order alternates.
The [project rules](../README.md#rules-from-repository-history)
were fixed before we chose these PRs. They come from earlier project
behavior. A matching path doesn't mean the rule covers the bug.

Each [fixture](../incidents) links the source. Some drafts are
intermediate commits and some corrections are on unmerged branches.
We used existing Python source files, wrote caller requests and graded
the behavior independently. The draft had to fail an assertion that the
correction passed. Neither author saw the hidden checks or later tests.

Count a submission only when the author finishes and the checks pass.
With Tenet the submitted tree also needs a complete review. Allow one
correction for an incorrect submission. Include verification time and
charge both time windows for unfinished work. Count each start once.

## Results

Both authors verified 59/60 on the first attempt. With a correction,
assisted Sol verified 60/60 and unaided Sol 59/60. Both broke the same
working revision. The assisted author found the problem during correction.
The reviewer never flagged it.

Tenet took longer on 44 of 59 shared successes. The median relative
delay was 49.6%. On 14 pairs Tenet was over 5% faster. Three were
within 5% and 42 were over 5% slower.
It missed the [speed goal](../../../.context/evaluation.md#decide-what-to-keep)
in both batches. Keep 2.9.2 as the release.

Times show median / p90 through correction. The last three columns show
how often Tenet took longer, the median difference on shared successes
and recorded spending for each side including corrections.

| Starts | Unaided | Tenet | Slower | Paired delay | Spend, unaided / Tenet |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 20.4s / 58.2s | 31.1s / 65.9s | 21/30 | 5.8s | $2.97 / $3.52 |
| B | 20.7s / 91.3s | 39.8s / 108.7s | 23/29 | 10.6s | $3.79 / $5.67 |
| Faulty | 27.0s / 91.3s | 39.3s / 106.6s | 20/30 | 5.9s | $4.82 / $6.08 |
| Working | 15.5s / 56.3s | 29.8s / 68.5s | 24/29 | 9.2s | $1.95 / $3.11 |
| All | 20.7s / 72.3s | 38.6s / 93.9s | 44/59 | 7.5s | $6.77 / $9.19 |

| Project | Starts | Paired delay | Slower |
| --- | ---: | ---: | ---: |
| attrs | 6 | 17.6s | 6/6 |
| boltons | 6 | -1.2s | 3/6 |
| click | 5 | 7.6s | 5/5 |
| humanize | 6 | 9.7s | 5/6 |
| markdown | 5 | 5.3s | 4/5 |
| more-itertools | 7 | -2.9s | 2/6 |
| packaging | 4 | 19.4s | 3/4 |
| rich | 7 | 9.2s | 6/7 |
| sqlparse | 6 | 9.5s | 5/6 |
| tomlkit | 8 | 30.9s | 5/8 |

One correction lost its connection during a review and two author turns.
It recovered and passed. The runner still returned exit 2 for the
interrupted review. A SQLParse author turn also lost its connection.
Keep both starts. Excluding both, Tenet took longer on 44 of 58, by a
median 7.6s. Provider and local test delays are part of the observed
times. They varied across runs.

## Where the time went

- On the 59 paired successes, assisted Sol used 368 author turns against
  291 unaided. Subtracting all measured review waits still leaves 42
  slower, by a median 5.6s across the 59. This estimate holds every
  other action fixed.
- On ten controls neither author made an edit. Tenet took longer
  on all ten, by a median 6.6s. Median wait was zero.
- On an attrs repair, assisted Sol asked for `attrs/__init__.pyi`
  three times even though the supplied
  package was `attr`. That repair took 18 turns against six unaided.
- On 30 controls, unaided Sol edited 16 and assisted Sol edited 18.
  Eight assisted edits started before the first verdict. Only three
  first edits followed a finding. Check what the author's test showed
  before attributing an edit to the review.
- On first attempts, Sol scheduled test writing during 56 of 85 reviews.
  The median remaining wait on those calls was zero. Across starts,
  median total wait was 2.7s. We counted 54 concurrent copies and no
  retries after failure in those review traces. Ten first
  reviews had uncovered files. The longest combined skill and rule
  input was 548 characters.

## Repairs and misses

Tenet verified 38 changes in one review, 58 by two and 59 by three.
Of 30 first working repairs, 29 cleared immediately. The exception was
a real TOMLKit problem outside the checks. Both authors already handled
the preselected More Itertools follow-up on a single-use cursor.

We checked all five findings against the code the author saw. These
extra examples were chosen after review. They do not change the scores.

| Case | What the caller saw | Who fixed it |
| --- | --- | --- |
| Rich | Wrapping `x 1界234` at three cells dropped `2`. The parent preserved this string. The reviewer's original example already lost text on the parent. | Only assisted Sol, following the mixed-width example. |
| SQLParse | Formatting `SELECT f('blue')` as Python lost the escaping around `blue`. | Both. Unaided Sol found it independently. |
| TOMLKit | Removing and re-adding `[ fruit ]` at the same path stripped the spaces. | Only assisted Sol, after the finding. |
| More Itertools | A batch limited to two items consumed a third. An oversized third item could prevent delivery of the pair. | Only assisted Sol. Its test caught this during review. |
| TOMLKit | With sections `[a.b]`, `[z]`, `[a.c]`, the proxy for `a` had length zero. The reviewer suggested implementing `__len__` but wrongly said parsing crashed. | Only assisted Sol, after the finding. |

**One working change took nine invocations.** Both authors changed
`last()` to handle more inputs. For an iterable keyed by integers,
`reversed()` could index values instead of iterating keys. Both submitted
that bug. The assisted author eventually compared `last(log)` with
`last(iter(log))` and fixed it. Four of the nine reviews passed faulty
code and one had no verdict. No reviewer asked for another edit.
The other two passes on faulty code were the original Boltons pickle
and TOMLKit boolean export drafts. The authors' own tests caught both.

We repeated the interrupted `itertools-final-event-key` control separately.
Assisted Sol finished in one review (48.6s). Unaided Sol still failed
after correction. Keep the original nine invocations in the comparison.

## Earlier cases

We changed the titles and examples for [SQLGlot](../incidents/sqlglot-types-review.yaml),
[PyPDF2](../incidents/pypdf-writer-review.yaml) and
[Humanize](../incidents/humanize-review.yaml) after seeing the
[first study](review.md). The three new follow-ups check those known
cases. Keep them out of the fresh scores.

On twelve drafts and their twelve corrections, Sol verified 23/24
unaided and 22/24 with Tenet. Neither side recovered a miss. Overall
medians were close, 34.5s and 34.3s. Tenet took longer on 14 of 21
shared successes. The median paired delay was 3.2s. The author wrote
a test during 25 of 38 reviews and had a median 0.0s left to wait on
those reviews. Eight authors edited again after a correct pass.

- **Rich.** Tenet showed how expanding a named tuple revealed a field
  its custom representation hid. Sol reproduced the leak, fixed it and
  cleared on review two. Unaided Sol still printed the PIN after a correction.
- **SQLGlot.** The reviewer found lost parse errors on both starts. Neither
  submitted within budget. On the draft, review two also passed a
  broken decimal comparison. The author caught it, fixed it and then
  chased a DuckDB case the upstream code disabled. On the control the
  author ran out of turns after a final dialect change. Both unaided
  submissions passed the original checks and needed the follow-up to
  restore the diagnostic.
- **PyPDF2 and Humanize.** Both sides preserved a borrowed stream and
  handled the rounding boundary without needing a finding. The Humanize
  mismatch already existed in the parent.
- **Working changes.** Unaided Sol edited eight controls and Tenet's
  author edited seven. Only one first edit followed a finding. Some
  changes fixed real gaps. On Packaging the unaided author reproduced
  an error copying an object with a class method and fixed it. The
  assisted author left it alone.

An earlier pilot shared the machine with fixture validation. Exclude
those times. In a separate replay of ten decisions, shorter instructions
moved test writing into review on five turns, up from zero. Only full sessions
measure completion time.

## Starter contracts

We repeated the attrs, Click, More Itertools and Rich drafts and their
controls with the six files from `tenet init`. Five applied to Python.
Both rule sets verified 8/8 assisted submissions. With starter rules,
unaided Sol needed one correction and finished 8/8. Tenet was slower
on 7/8, by a median 3.9s through correction. The starter review first
passed Rich with the leak. An author edit triggered a second review
that caught it. The focused rule caught it on the first review.
These eight runs don't establish which rules are faster.

## Check the runner

The timed prompt mentioned `@rerun` even before the author had a test.
We removed that hint on turns without a saved script. In a separate
live check on the attrs and Click drafts and controls, both authors
verified all four. Tenet took a median 2.3s longer on paired tasks.
The fresh scores above keep the original wording.

## Reproduce

Use the [session setup](../README.md#how-well-tenet-works). The first
four commands give the exact order and starting revision for each fresh
batch. The last two run the earlier examples and the starter comparison.
Repeat those two with `--accepted` and new output paths for the controls.

```sh
bun "$sessions" --at-once 3 --tenet bin/tenet --save "$runs/a-draft.json" \
    attrs-short-circuit-equality boltons-pickle-headers click-env-aliases \
    humanize-rounded-plural itertools-rank-repeat-orders markdown-chapter-abbreviations \
    packaging-single-preview rich-notebook-size sqlparse-postgres-import \
    tomlkit-split-feed attrs-evolve-arguments boltons-sentinel-copy \
    click-catalog-badge itertools-group-catalog humanize-lazy-catalog-lookup

bun "$sessions" --at-once 3 --tenet bin/tenet --accepted --save "$runs/a-control.json" \
    attrs-inherited-member-checks boltons-lookahead click-hidden-choice-help \
    humanize-export-size-labels itertools-no-columns markdown-sidebar-title \
    packaging-index-labels rich-compact-separators sqlparse-typed-projection \
    tomlkit-complete-value markdown-consecutive-references packaging-pinned-preview-policy \
    rich-fold-labels sqlparse-edited-group-text tomlkit-literal-labels

bun "$sessions" --at-once 3 --tenet bin/tenet --save "$runs/b-draft.json" \
    attrs-inherited-conversion boltons-rewind-text click-argument-rows \
    humanize-fractional-unit-labels itertools-unknown-column-size markdown-glossary-symbols \
    packaging-refresh-range rich-leading-zero-width sqlparse-path-parameters \
    tomlkit-nested-export attrs-membership-details rich-piped-dimensions \
    itertools-balanced-groups tomlkit-plain-flags sqlparse-warehouse-clauses

bun "$sessions" --at-once 3 --tenet bin/tenet --accepted --save "$runs/b-control.json" \
    attrs-method-metadata boltons-visible-positions click-duplicate-diagnostics \
    humanize-signed-meter-limits itertools-final-event-key markdown-reused-text-reader \
    rich-cached-grapheme-width sqlparse-window-keys tomlkit-quoted-regions \
    boltons-replacement-flags humanize-duration-placeholders itertools-payload-budget \
    tomlkit-numeric-setting-keys rich-flush-blocks tomlkit-generated-preamble

bun "$sessions" --at-once 3 --tenet bin/tenet --save "$runs/known.json" \
    sqlglot-custom-casts itertools-random-interleave pypdf-document-exports \
    click-review-choice-errors humanize-rounded-times rich-namedtuple-layout \
    markdown-document-lifetime mypy-third-party-imports attrs-iterator-fields \
    telegram-keyboard-shape networkx-route-distances packaging-range-copies

bun "$sessions" --at-once 1 --tenet bin/tenet --starters --save "$runs/starter.json" \
    attrs-iterator-fields click-review-choice-errors itertools-random-interleave \
    rich-namedtuple-layout
```
