---
id: evidence
kind: package
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/schemas/**"
  - "workspaces/evals/src/**"
---

# Evidence guarantees

## Account for every requested obligation. {#coverage}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Build an independent inventory of clause × subject × verification scope, including nested contracts. Reconcile results by identity before counting. Assign exactly one terminal outcome per request.

```text
applicable = requested + excluded
requested = holds + violated + unverified
```

Explain exclusions. Count reused results within their outcomes. Treat missing assessments as unverified. Reject duplicate or unknown identities and an unexpectedly empty inventory. Test a duplicate masking an omission even when totals balance.

## Award only supported outcomes. {#support}

Implements [Strict types](../engineering/CONTRACT.md#strict-types).

Validate evidence against its subject, effective requirement and claimed conclusion. A partial predicate proves only its own claim. Preserve confirmed mechanical failures and require independent confirmation for blocking semantic findings. Missing evidence, ambiguity and unresolved disagreement cannot establish compliance.

## Permit zero stale clearances. {#validity}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Reuse completed evidence only after validating positive and negative dependencies, policy, subject, scope, configuration and verifier identity. For semantic results, include the conservative dependency boundary, mechanical results, skill digests, provider, model, effort and verification settings. Widen uncertain boundaries or recompute. Test adding an implementation to an empty set and changing a transitive caller.

## Seal one immutable report per completed check. {#sealed-report}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Bind the report to its snapshot, policy, inventory, outcomes and evidence references. Compare the sealed bytes before and after rendering, restart and follow-up. Deleting `.tenet/` may remove history. Cold verification must still produce correct outcomes without private state.

## Verify compact evidence by identity. {#compact}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

For `tenet.check/2`, bind the exact membership of grouped exclusions and the digests of packed proofs and dependency records. Compare compact and expanded views by identity. Preserve shared causes and nonblocking advisories. Reject corrupt membership or proof blocks before serving evidence.

## Share identical evidence without merging run histories. {#shared-blocks}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Store identical proofs and dependencies in one content-addressed block across runs. Restore each run’s reuse flags, citations and exact report bytes. Verify warm replay after the cold run expires. Retain the block until the last referencing run expires.

## Preserve verifiable dependency paths across shared proofs. {#dependency-groups}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Record ordered direct dependencies and share identical dependency sets by canonical query identity, result digest and child group. Reuse verified evidence only while the seal remains immutable. Verify external records and all referenced groups before answering a question or republishing a restored run. Keep earlier run formats readable.
