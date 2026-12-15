---
id: product
kind: package
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/schemas/**"
  - "workspaces/web/content/**"
---

# Product guarantees

## Keep Tenet check-only. {#check-only}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Give the semantic linter and PR reviewer zero capability to mutate production code. Inspect command handlers, model tools, delegated processes and recovery paths. Compare source trees before and after success, failure and cancellation. Confine experiments to disposable isolation. Only explicit adoption may update repository configuration.

## Expose four commands. {#four-commands}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Derive help and public references from the same command definitions. Verify the complete command list and the behavior of each entry.

- `status` explains current or hypothetical placement, owner, canonical example, allowed imports, hazards, governing clauses and expected footprint without inference. Bare `tenet` shows status.
- `check` verifies selected obligations. `check --all --reshape` previews dependency-ordered changes even without adoption. Recompute the roadmap from repository state.
- `ask` explains a sealed finding or evaluates an alternative against its recorded evidence. Identify the checked snapshot and distinguish advice from requirements.
- `sync` adopts or updates standards idempotently without inference. Preserve authored policy and support a read-only `--dry-run`.

## Preserve authority across projections. {#authority}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Evaluate affected combinations of base and proposed policy against base and proposed code. Accept a replacement that preserves the guarantees. Require an explicit authorized decision for weaker intent. Identify affected owners, missing projections, obsolete checks and unresolved decisions. Exercise both an authorized change and a deletion that hides a defect.

## Preserve comparison and adoption authority. {#migration}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

A migration check with `--head-only` requires `--all --mechanical` and records an unverified comparison. Preserve prior scope when reviewing exclusions, explicit `[roles]`, a `topology:` binding or a `ceiling_ratchet`. Only a decision bound to the root owner’s effective authority may grant size debt. Keep the Git seed fixed and lower the allowance when the base shrinks.
