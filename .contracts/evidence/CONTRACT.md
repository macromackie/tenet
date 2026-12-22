---
id: evidence
kind: package
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/schemas/**"
scopes:
  coverage:
    - "workspaces/core/src/{contracts,check,review,tools}/**"
    - "workspaces/core/src/cli/{check,progress}.ts"
    - "workspaces/core/schemas/**"
    - "workspaces/evals/src/**"
  outcomes:
    - "workspaces/core/src/{check,review,tools}/**"
    - "workspaces/core/src/cli/{check,progress,exit}.ts"
    - "workspaces/core/schemas/**"
    - "workspaces/evals/src/**"
  support:
    - "workspaces/core/src/{check,review,tools,snapshot}/**"
    - "workspaces/core/schemas/**"
    - "workspaces/evals/src/**"
  validity:
    - "workspaces/core/src/{check,review,tools,contracts,graph,storage,snapshot}/**"
    - "workspaces/core/src/cli/{check,working-tree,repository}.ts"
    - "workspaces/core/schemas/**"
    - "workspaces/evals/src/**"
  trajectory:
    - "workspaces/core/src/{storage,check,review}/**"
    - "workspaces/core/src/cli/{check,ask,repository,observability}.ts"
    - "workspaces/core/schemas/**"
    - "workspaces/evals/src/**"
  sealed-report:
    - "workspaces/core/src/{storage,check,review,snapshot}/**"
    - "workspaces/core/src/cli/{check.ts,repository.ts,working-tree.ts,render/**}"
    - "workspaces/core/schemas/**"
    - "workspaces/evals/src/**"
---

# Checklist evidence

## Account for every row and claim. {#coverage}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Freeze the expected IDs independently of reviewer output. Create one row per authored contract across root and nested scopes and one per explicitly adopted standard rule. Use stable IDs such as `core.review` and `typescript@1#tsc`. Group rules by pack for display. Keep removed IDs through comparison.

Within each row, identify the claims by requirement, policy and code sides and verification scope. Attach the governed set once. A prose guarantee needs a coherent investigation across its scope. Files, targets, clauses, workers and retries add no rows. For universal claims, account for every member with individual evidence or a proven common guard. Sampling cannot establish completeness.

Reconcile exact expected and settled IDs, including partitions, before counting. Reject unknown IDs and duplicates even when totals match. An unexpectedly empty plan or missing member cannot pass. Test one duplicate masking an omission.

## Count each row once. {#outcomes}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

`check` owns row transitions. Fresh work moves from pending to running before it settles during live review. The host starts required probes alongside the coordinator. Reviewers join or request shared work. Only the host can settle a pending row directly through proven lack of impact, inapplicability or validated reuse. Give each a reason. Missing discovery, permission or tools never justify skipping work.

A confirmed violation makes a row fail even with outstanding claims. Otherwise unresolved work makes it inconclusive. Require support for every applicable claim to pass. Label a pass unchanged only when all its required evidence validates from history. Count that pass once. Report completeness independently of failures. Test an early failure followed by a timeout.

## Award only supported outcomes. {#support}

Implements [Strict types](../engineering/CONTRACT.md#strict-types).

Bind receipts and citations to frozen inputs, exact subjects, policy, side and result. Verify the path, range, UTF-16 coordinates and quoted bytes against the exact raw ranges the host delivered in committed results. Check contiguous coverage before combining pages. Withhold sensitive ranges with an explicit gap and preserve safe neighbors byte for byte.

A tool settles only the condition it tested. Preserve confirmed diagnostics even if review stops.

A judgment of compliance requires positive evidence, a reason covering the claim and consideration of a plausible counterexample. Independently confirm behavioral blockers. Keep conflicting evidence open. A valid citation alone cannot establish the conclusion.

## Never reuse a result whose evidence is stale. {#validity}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Rebuild membership and compare BLAKE3 manifests before reuse. Bind all inputs that affected the decision.

- **Policy** includes full contract text, inherited rules, scope and subjects.
- **Source** includes governed files, transitive imports, reverse callers, generated inputs and files or search results whose absence affected the decision.
- **Tools** include checker code, inputs, schemas, receipts and verifier implementation, capabilities and limits.
- **Reviewer settings** include role instructions, provider, model, effort, other settings and trust context.
- **Observed history** includes consulted seals, empty queries and every nested consultation, including filtered inputs.

Include relevant observations outside declared scope. If attribution is uncertain, widen to the batch, workspace or repository, or recheck.

For an identical complete request, validate the sealed result and its references before replay. After an edit, carry forward only fully supported, compatible passes. Reopen failed, partial, disputed, superseded or invalidated work. Keep direct references to the original verification. With `--fresh`, bypass prior verdicts, receipt hits, analysis summaries and historical hints while sharing identical work within this run.

## Preserve what reviewers saw and did. {#trajectory}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Under `.tenet/v2/`, retain frozen manifests, run lineage, root and child `pi-durable` JSONL sessions, instructions, assignments, messages and tool calls. Keep exact delivered excerpts, output artifacts, errors, empty reads, truncation, retries, rejected updates, challenges, decisions, timing and usage across compaction. Distinguish available material from what each worker saw. Preserve recoverable result objects and delivered pages. Link each selection to its committed outer entry, nested calls and observation IDs. Account for every attempt through compaction and recovery. Record replay origins when a live-authorized check replays a validated prior seal.

Index evidence, consultations and delivered pages. Verify each distinct result object once. Check every consultation and historical reference against its original manifest and trust context even when several share a result. Require exactly one archive entry per delivered observation. Reject duplicate observation links, missing deliveries and mismatched history references.

Remove secrets before delivery or recording. Restrict access to the repository and authorized actors. Keep raw history out of public reports and uploads. Retain cited evidence while its result depends on it. Disclose expired or missing records. Test a pre-compaction child read after a checkout edit.

## Publish one immutable report per check. {#sealed-report}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Write artifacts before references. Bind snapshot, policy, plan, receipts, outcomes, evidence and closed session digests to the report in one run manifest. Retain and verify referenced result objects, chunks, entry links and original seals. Validate the manifest before reuse or follow-up. Publish atomically under one writer. Recover interrupted publication once without repeating review. Indexes may speed up verification but cannot establish validity. Reject results arriving after publication or loss of writer ownership. Mark a run superseded if the tree moves.

Compare sealed bytes after rendering, restart and follow-up. Reject corrupted references. A cold check after deleting disposable state must still assess the repository correctly.
