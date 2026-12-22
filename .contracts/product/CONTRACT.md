---
id: product
kind: package
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/schemas/**"
  - "workspaces/web/content/**"
  - "README.md"
scopes:
  four-commands:
    - "workspaces/core/src/{main.ts,cli/**,check/checklist/commands.ts}"
    - "workspaces/core/schemas/**"
    - "workspaces/web/content/**"
    - "README.md"
  scope:
    - "workspaces/core/src/{snapshot,graph,contracts,check}/**"
    - "workspaces/core/src/cli/{check,parse,definitions,working-tree}.ts"
    - "workspaces/core/schemas/**"
    - "workspaces/web/content/**"
    - "README.md"
  recheck:
    - "workspaces/core/src/{check,storage,review,snapshot}/**"
    - "workspaces/core/src/cli/{check,ask,parse,working-tree}.ts"
    - "workspaces/core/schemas/**"
    - "workspaces/web/content/**"
    - "README.md"
  authority:
    - "workspaces/core/src/{contracts,check,review,tools}/**"
    - "workspaces/core/schemas/**"
    - "workspaces/web/content/**"
    - "README.md"
  roles:
    - "workspaces/core/src/{contracts,graph,tools,check}/**"
    - "workspaces/core/schemas/**"
    - "workspaces/web/content/**"
    - "README.md"
  ratchet:
    - "workspaces/core/src/{contracts,graph,tools,snapshot}/**"
    - "workspaces/core/schemas/**"
    - "workspaces/web/content/**"
    - "README.md"
  generated-sources:
    - "workspaces/core/src/{snapshot,contracts,graph,tools,check}/**"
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

Derive help and reference material from these command definitions. Bare `tenet` means `tenet status`. Answer `--help` and `--version` directly without constructing a service layer. Reject unknown arguments and conflicting output options.

```text
tenet status [path] [--json]
tenet check [--base <ref>] [--all] [--fresh] [--json | --github]
tenet check <R42/F7|R42/C12> [message] [--json | --github]
tenet ask <R42|R42/F7|contract[#clause]> [question] [--json]
tenet sync [--dry-run] [--json]
```

- `status` inspects local configuration, repository health, contract scope, last check freshness and placement for an existing or hypothetical path (owner, verified example when available, imports, hazards, clauses and expected edits). It does not run checks or reviews.
- `check` runs live review on one durable checklist. The host starts required probes alongside the coordinator, who can investigate directly or delegate to workers. Reviewers share probes and approved scripts. `--fresh` forces a new evaluation.
- `ask` retrieves a verified historical record and uses live inference when answering a supplied question. Identify the snapshot for the run, finding, contract or clause. Distinguish policy from advice and cite what reviewers observed.
- `sync` previews or records explicit pack adoption in `tenet.toml`. A dry run leaves configuration untouched. It does not run checks or reviews.

`tenet check` and `tenet ask` require `OPENROUTER_API_KEY`. Unset `TENET_MAX_TOKENS`, `TENET_MAX_USD` and `TENET_MAX_WALL_MS` receive strictly positive defaults. Exit 3 at startup for missing credentials or invalid limits, including non-positive values. Never offer an offline mode or zero-budget bypass.

## Review the effects of the current change by default. {#scope}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Compare the frozen working tree, including staged, unstaged and untracked source, with `HEAD`. For `--base <ref>`, use the Git merge base with the named ref. Show the resolved comparison. Follow affected callers, dependencies, ownership, generated inputs and policy changes on both sides, including moves and deletions.

Keep every contract and adopted rule visible. Mark a row `unaffected` only when complete impact analysis establishes that the change cannot reach it. Widen uncertain scope or report a gap. Distinguish an empty diff from missing discovery. Offer `--all` on a clean tree. It requests a whole-repository audit and retains the comparison for authority and debt.

## Recheck edits without losing review history. {#recheck}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

After validating live credentials and positive limits, replay an identical, validated complete live result without redundant LLM calls. Preserve any failures. After edits, mark verified passes such as `✓ unchanged since R41` with their original run. Explain each reopened row. Start a linked coordinator with the exact change since the last check available separately from the Git comparison. Preserve the original evidence for `ask`. Test a partial fix, a new caller and recurrence over at least 15 edits.

A reply inherits its recorded comparison and scope. Reject `--base`, `--all` and `--fresh` on replies. Treat the caller’s message as an untrusted lead. Require independent evidence before reversing a behavioral finding.

## Preserve authority across projections. {#authority}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Evaluate affected combinations of base and proposed policy against base and proposed code. Accept equivalent implementations. Trace removed requirements, missing projections, obsolete checks, owners and consumers. Keep removed rows visible through comparison. Group lost coverage once per subject and revision with all relevant clause IDs. Distinguish inherited failures from new defects.

Require a decision from the trusted base owner for weaker intent. Validate the scoped `.contracts/decisions.yaml` record against that authority, prior digest, reason and exact successors. For nonempty replacements require successor digests or the approved disposition digest. Reassess relevant edits. A proposed owner cannot authorize itself. A demonstrated unauthorized weakening fails. Unavailable comparison or approval evidence leaves a gap. Exercise an authorized replacement and a deletion that hides a defect.

## Require root approval for lost production coverage. {#roles}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Default recognized lockfiles to generated. Reject conflicting explicit roles. Identify the files losing production checks and their prior violations. Require one base root owner’s decision in the repository’s `.contracts/decisions.yaml` with `replaces: [roles]`, `successor: [roles]` and the previous and proposed role digests in `from` and `to`.

## Confine size debt to the authorizing workspace. {#ratchet}

Implements [Production ceilings](../engineering/CONTRACT.md#ceilings).

Allow a single root `ceiling_ratchet` bound to the authorizing clause’s owner and effective `from` digest in both policies. Its scope starts at the directory containing that contract’s `.contracts/`. Keep the Git seed fixed and prohibit adding rules to an active allowance. An allowance cannot erase violations already present when it was introduced. Test siblings, new subjects and regrowth after a committed reduction.

## Capture explicitly declared generated sources. {#generated-sources}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Only literal repository-relative JavaScript or TypeScript sources in `[roles].generated` can add ignored compiler and resolver inputs. Freeze bytes or absence. Keep these auxiliary files outside ordinary discovery, ownership and size checks. Preserve tracked coverage and historical Git inputs. Never run a generator or infer its output is current.
