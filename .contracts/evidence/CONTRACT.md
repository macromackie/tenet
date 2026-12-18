---
id: evidence
kind: package
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/schemas/**"
---

# Checklist evidence

## Account for every row and claim. {#coverage}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Freeze the expected IDs independently of reviewer output. Create one row per authored contract across root and nested scopes and one per explicitly adopted standard rule. Use stable IDs such as `core.review` and `typescript@1#tsc`. Group rules by pack for display. Keep removed IDs through comparison.

Within each row, identify the claims by requirement, policy and code sides and verification scope. Attach the governed set once. A prose guarantee needs a coherent investigation across its scope. Files, targets, clauses, workers and retries add no rows. For universal claims, account for every member with individual evidence or a proven common guard. Sampling cannot establish completeness.

Reconcile exact expected and settled IDs, including partitions, before counting. Reject unknown IDs and duplicates even when totals match. An unexpectedly empty plan or missing member cannot pass. Test one duplicate masking an omission.

## Count each row once. {#outcomes}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

`check` owns row transitions. Fresh work moves from pending to running before it settles during live coordinator and subagent review, with deterministic probes invoked as agent tools. Only the host can settle a pending row directly through proven lack of impact, inapplicability or validated reuse. Give each a reason. Missing discovery, permission or tools never justify skipping work.

A confirmed violation makes a row fail even with outstanding claims. Otherwise unresolved work makes it inconclusive. Require support for every applicable claim to pass. Label a pass unchanged only when all its required evidence validates from history. Count that pass once. Report completeness independently of failures. Test an early failure followed by a timeout.

## Award only supported outcomes. {#support}

Implements [Strict types](../engineering/CONTRACT.md#strict-types).

Bind receipts and citations to actual frozen inputs, exact subjects, policy, side and result. Check path, range, UTF-16 coordinates and quoted bytes. Require exact raw ranges delivered by the host in committed results. Verify contiguous coverage before combining pages. Withhold sensitive ranges with an explicit gap and preserve safe neighbors byte for byte. A tool settles only its tested predicate. Preserve confirmed diagnostics even if review stops. Require positive evidence, a reason covering the claim and consideration of a plausible counterexample for a judgment of compliance. Independently confirm behavioral blockers. Conflicting evidence remains open. A valid citation alone cannot establish the conclusion.

## Permit zero stale clearances. {#validity}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Rebuild membership and compare BLAKE3 manifests before reuse. Include full contract text and inherited policy, scope, subjects, governed files, transitive imports and reverse callers, generated inputs, negative dependencies, checker code, tool inputs and receipts. Bind the verifier implementation, role instructions, tool schemas, provider, model, effort, settings and trust context. Bind verifier capabilities and limits, consulted history seals, negative queries and every nested consultation, including filtered inputs. Include decision-relevant observations outside declared scope. When attribution is uncertain, widen to the batch, workspace or repository, or recheck.

For an identical complete request, validate the sealed result and its references before replay. After an edit, carry forward only fully supported, compatible passes. Reopen failed, partial, disputed, superseded or invalidated work. Keep direct references to the original verification. With `--fresh`, bypass prior verdicts, receipt hits and historical hints while sharing identical work within this run.

## Preserve the full observable trajectory. {#trajectory}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Under `.tenet/v2/`, retain frozen manifests, run lineage, root and child `pi-durable` JSONL sessions, instructions, assignments, messages and tool calls. Keep exact delivered excerpts, output artifacts, errors, empty reads, truncation, retries, rejected updates, challenges, decisions, timing and usage across compaction. Distinguish available material from what each worker saw. Preserve recoverable result objects and delivered pages. Link each selection to its committed outer entry, nested calls and observation IDs. Account for every attempt through compaction and recovery. Record replay origins when a live-authorized check replays a validated prior seal.

Remove secrets before delivery or recording. Restrict access to the repository and authorized actors. Keep raw history out of public reports and uploads. Retain cited evidence while its result depends on it. Disclose expired or missing records. Test a pre-compaction child read after a checkout edit.

## Publish one immutable report per check. {#sealed-report}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Write artifacts before references. Bind snapshot, policy, plan, receipts, outcomes, evidence and closed session digests to the report in one run manifest. Retain and verify referenced result objects, chunks, entry links and original seals. Validate the manifest before reuse or follow-up. Publish atomically under one writer. Recover interrupted publication once without repeating review. A rebuildable index cannot confer authority. Fence late results and mark a run superseded if the tree moves.

Compare sealed bytes after rendering, restart and follow-up. Reject corrupted references. A cold check after deleting disposable state must still assess the repository correctly.
