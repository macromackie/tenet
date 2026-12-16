---
id: product
kind: package
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/schemas/**"
  - "workspaces/web/content/**"
  - "README.md"
---

# One check, one checklist

## Keep Tenet check-only. {#check-only}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Leave production files, Git state, policy and remote reviews under caller control. Only explicit `sync` may update `tenet.toml`. Confine run state to private storage and scratch writes to disposable isolation. Compare the tree before and after success, failure, cancellation, recovery and follow-up. Give no model, child or check script permission to edit the project or publish comments.

## Expose four commands. {#four-commands}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Derive help and reference material from these command definitions. Bare `tenet` means `tenet status`. Keep help and version available offline. Reject unknown arguments and conflicting output options.

```text
tenet status [path] [--json]
tenet check [--base <ref>] [--all] [--fresh] [--json | --github]
tenet ask <run[/finding] | contract[#clause]> [question] [--json]
tenet sync [--dry-run] [--json]
```

- `status` reports health, scope, last check freshness and the next useful action. For an existing or hypothetical path, show placement, owner, verified example when available, imports, hazards, clauses and expected edits without inference.
- `check` reviews the requested scope on one durable checklist. `--fresh` forces a new evaluation.
- `ask` explains a recorded run, finding, contract or clause. Identify the selected snapshot, distinguish policy from advice and cite what reviewers observed.
- `sync` previews or records explicit adoption without inference. A dry run leaves configuration untouched.

## Review the effects of the current change by default. {#scope}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Compare the frozen working tree, including staged, unstaged and untracked source, with `HEAD`. For `--base <ref>`, use the Git merge base with the named ref. Show the resolved comparison. Follow affected callers, dependencies, ownership, generated inputs and policy changes on both sides, including moves and deletions.

Keep every contract and adopted rule visible. Mark a row `unaffected` only when complete impact analysis establishes that the change cannot reach it. Widen uncertain scope or report a gap. Distinguish an empty diff from missing discovery. Offer `--all` on a clean tree. It requests a whole-repository audit and retains the comparison for authority and debt.

## Recheck edits without losing review history. {#recheck}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Replay an identical, validated complete result with zero LLM calls. Preserve any failures. After edits, mark verified passes such as `✓ unchanged since R41` with their original run. Explain each reopened row. Start a linked coordinator with the exact change since the last check available separately from the Git comparison. Preserve the original evidence for `ask`. Test a partial fix, a new caller and recurrence over at least 15 edits.

## Preserve authority across projections. {#authority}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Evaluate affected combinations of base and proposed policy against base and proposed code. Accept equivalent implementations. Trace removed requirements, missing projections, obsolete checks, owners and consumers. Keep removed rows visible through comparison. Group lost coverage once per subject and revision with all relevant clause IDs. Distinguish inherited failures from new defects.

Require a decision from the trusted base owner for weaker intent. Validate the scoped `.contracts/decisions.yaml` record against that authority, prior digest, reason and exact successors. Reassess relevant edits. A proposed owner cannot authorize itself. A demonstrated unauthorized weakening fails. Unavailable comparison or approval evidence leaves a gap. Exercise an authorized replacement and a deletion that hides a defect.

## Require root approval for lost production coverage. {#roles}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Default recognized lockfiles to generated. Reject conflicting explicit roles. Identify the files losing production checks and their prior violations. Require one base root owner’s decision in the repository’s `.contracts/decisions.yaml` with `replaces: [roles]`, `successor: [roles]` and the previous and proposed role digests in `from` and `to`.

## Confine size debt to the authorizing workspace. {#ratchet}

Implements [Production ceilings](../engineering/CONTRACT.md#ceilings).

Allow a single root `ceiling_ratchet` bound to the authorizing clause’s owner and effective `from` digest in both policies. Its scope starts at the directory containing that contract’s `.contracts/`. Keep the Git seed fixed and prohibit adding rules to an active allowance. Retain prior violations when assessing new allowances. Test siblings, new subjects and regrowth after a committed reduction.

## Capture explicitly declared generated sources. {#generated-sources}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Only literal repository-relative JavaScript or TypeScript sources in `[roles].generated` can add ignored compiler and resolver inputs. Freeze bytes or absence. Keep these auxiliary files outside ordinary discovery, ownership and size checks. Preserve tracked coverage and historical Git inputs. Never run a generator or infer its output is current.
