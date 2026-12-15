---
id: core.review
kind: machine
owner: core
example: { path: src/review/execute.ts, export: execute, shape: function }
governs:
  - "src/review/**"
  - "src/evidence/**"
  - "src/storage/**"
---

# Semantic review

## Give Pi ownership of child lifetimes. {#owned-children}

Implements [Check-only execution](../../../../.contracts/product/CONTRACT.md#check-only).

Use `@earendil-works/pi-durable@1.10.0` for foreground task-owned children, parked waits, cancellation and recovery. Start with four concurrent reviewers under one deadline and budget. Reserve before calls and account for retries and compaction. Reconcile uncertain charges. Exercise restart during a wait and deduplicate by stable submission identity.

## Freeze the prompt prefix for each run. {#prompt-prefix}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Pin the role instructions, tool definitions and adopted policy before dispatch. Append variable assignments after the frozen prefix. Verify prefix stability across sibling tasks of the same role and bind skill digests to evidence. Use only `coordinate.md`, `review.md`, `challenge.md` and `answer.md` with role-appropriate subsets of `checklist`, `read`, `search`, `probe`, `classify`, `review` and `submit`.

## Limit classifiers to routing. {#routing}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Optional Jev 1.14 classification may group work or suggest investigation depth. It cannot clear, exclude, suppress or authorize an exception. Test misleading and unavailable classifications against the original inventory.

## Challenge each proposed blocking semantic violation independently. {#challenge}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Supply the challenger with the frozen requirement and primary evidence without the first reviewer’s narrative. Require independent confirmation. Keep unresolved disputes unverified. Reassess a refuted proposal unless positive evidence settles it. Test that no reviewer can reverse a mechanical failure.

## Keep answers separate from sealed history. {#answer}

Implements [Immutable reports](../../../../.contracts/evidence/CONTRACT.md#sealed-report).

For `ask`, fork the completed semantic session read-only or use recorded mechanical evidence. Cite the checked snapshot and disclose missing evidence or later edits. Verify that follow-up leaves the report and original session byte-identical.

## Expire advisory observations. {#playbook}

Implements [Policy authority](../../../../.contracts/product/CONTRACT.md#authority).

Regenerate `.tenet/playbook.md` within 2,000 tokens from repeated validated observations. Load only relevant sections. Drop entries with stale evidence or dependency fingerprints. Test that suggestions cannot grant privileges, change policy or lower severity.
