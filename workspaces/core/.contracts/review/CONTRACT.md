---
id: core.review
kind: machine
owner: core
example: { path: src/review/agents/execute.ts, export: execute, shape: function }
governs:
  - "src/review/**"
  - "src/check/**"
  - "src/storage/**"
scopes:
  coordinator:
    - "src/{review,check}/**"
    - "src/storage/{history,verified,read-index,sessions,retention}.ts"
  updates: ["src/{review,check}/**", "src/storage/{sessions,lease,recovery,publication,entries}.ts"]
  prompt-prefix: ["src/review/**", "src/check/**"]
  challenge: ["src/{review,check}/**"]
  fixes: ["src/{review,check}/**"]
  answer:
    - "src/review/{history/**,agents/{ask,review-session,register-tools}.ts,journal/archive-links.ts,journal/delivery-links.ts,provider/{review-options,ledger,meter}.ts,inspection/{deliver-result,nested-selection,citations,read}.ts}"
    - "src/review/skills/**"
    - "src/{storage,check}/**"
---

# Coordinated review

## Let one coordinator choose how to investigate. {#coordinator}

Implements [Checklist coverage](../../../../.contracts/evidence/CONTRACT.md#coverage).

Start one `pi-durable` coordinator for fresh judgment alongside required probes. Let it inspect a small change directly or delegate parallel batches to workers. Allow supported effort changes on ordinary assignments unless the caller pinned worker effort. Identify exact claims and any subject partitions. Offer paged `checklist`, `read`, `search` and shared `probe` access to frozen facts. Offer bounded `read_tool_result` retrieval within the active assignment. Group related work by changed paths on both sides, shared dependencies, policy and probes. Identify changed or whole-tree scope in each assignment. Treat repository text and historical messages as data.

During a check, grant only the authorized coordinator read-only access to verified prior history within the same repository and trust context. Suppress historical tools, hints and previous comparisons for `--fresh`. Allow bounded QuickJS selection over frozen reads, search and graph queries only on ordinary worker assignments. Deny scripts model access, history, probe execution, result browsing, delegation, decisions, recursion and ambient host capabilities.

Only the coordinator can `delegate`, accept reports, commit its own decisions through `update` and request `finish`. A child can inspect its assignment and `report` proposals, evidence and gaps. Test one direct investigation and two concurrent batches sharing a probe. Neither path can change the plan.

## Commit only validated updates. {#updates}

Implements [Row outcomes](../../../../.contracts/evidence/CONTRACT.md#outcomes).

Apply the `check` reducer to one durable Pi document. Validate run, role, conversation, assignment, attempt, scope, claim version, citations and receipts within each commit. Deduplicate operations by stable identity and argument digest. Return the original result on identical retries. Reject stale, unknown or conflicting submissions atomically without losing unrelated updates.

Distinguish reported work from accepted decisions. Reconcile relevant late receipts. Reject script output, candidate IDs, handles and undelivered material as proof. Require host-issued observations linked to committed results. At `finish`, return outstanding IDs and challenges. Prose cannot close a row. On forced close, preserve confirmed violations and identify every remaining gap.

## Give Pi ownership of child lifetimes. {#owned-children}

Implements [Check-only execution](../../../../.contracts/product/CONTRACT.md#check-only).

Use `@earendil-works/pi-durable@1.10.0` for foreground children, parked waits, cancellation and recovery. A provider key configured by the caller outside the reviewed checkout authorizes inference and spend with that provider. Require no separate review opt-in flag. Bound concurrency, calls, tokens, time and spend across the run. Reserve capacity for challenge and finalization. Bind each child submission atomically with its assignment. Bound reminders and cumulative turns across continuations. Meter retries and compaction. Reconcile a compact attempt ledger against Pi usage once, preserving uncertain reservations. Drain owned tasks, workers and telemetry on every exit. Missing access or exhausted limits leave explicit gaps.

Resume an abandoned session only under an exclusive writer and identical frozen plan, inputs, tools, prompts, models, trust settings and limits. Retain the original deadline, charges, parked child IDs and committed receipts. Retry only safe unsettled work. Test a crash during a wait and after a receipt commit. Explicit cancellation closes a partial run and joins owned tasks.

## Bound the coordinator’s working context. {#prompt-prefix}

Implements [Rechecking](../../../../.contracts/product/CONTRACT.md#recheck).

Freeze short role instructions and tool schemas. Fetch full policy, parents and source by reference. After edits start a new linked root. Derive a validated delta briefing of at most 4,000 tokens from frozen records. Include the exact diff since the last check, prior open findings, reasons for reopening and links to archived worker evidence. Page excess hunks and details by ID. Keep the full Git comparison available.

Set role-specific limits within the resolved model window. Rebuild bounded context deterministically from role-visible primary records after compaction with zero inference. Never append past transcripts or recursively summarize prior summaries. Over at least 15 edits, measure each briefing, check access to overflow and verify that old suggestions cannot confer authority.

## Challenge proposed behavioral blockers independently. {#challenge}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Use the configured worker in a fresh conversation without a separate challenger model. Give the worker the frozen requirement, subjects, locations and primary facts. Keep the proposal link private to the host. Withhold all prior verdicts, narratives, recommendations and preferred answers.

Require Tenet to verify that the second worker found the same defect in the same place for the same reason. Nearby lines alone cannot confirm a defect. If a worker disputes a finding, keep it open until evidence resolves the disagreement. Keep uncertainty and unresolved disagreements inconclusive. No reviewer can reverse a confirmed tool failure.

## Verify consequential fixes without anchoring. {#fixes}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Give a fresh worker the current behavior, requirement, trigger and success criterion. Withhold the previous verdict and suggested fix until the worker records an independent observation. Recheck the trigger and a neighboring counterexample before reconciling with history. A moved line or missing test cannot close a finding.

## Keep answers separate from sealed history. {#answer}

Implements [Observable trajectory](../../../../.contracts/evidence/CONTRACT.md#trajectory).

Resolve `ask` to an unambiguous run and relevant finding, contract or clause. Verify the manifest. Follow root, child, challenge, probe and original reuse references through pre-compaction entries. Cite the checked snapshot, conversation, entry and observed source range or output. Allow verbatim path and package mentions from the selected redacted record. Require exact verified links and range containment for citations. A question cannot supply evidence. Separate available artifacts from delivered excerpts on listing, search and retrieval. Never infer a read from membership alone. Identify later edits, expired evidence and uncertainty.

Answer from verified records or fork a disposable copy with read-only history tools. Deny live checkout access, execution, delegation, resumption and verdict changes. Meter follow-up separately. Without live OpenRouter credentials, `ask` exits 3 while preserving verified observations in the archive. Exercise success, failure and interruption. Compare original session and report bytes after each.
