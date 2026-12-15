---
id: core.queries
kind: machine
owner: core
example: { path: src/kernel/runtime.ts, export: createRuntime, shape: function }
governs:
  - "src/kernel/**"
  - "src/snapshot/**"
  - "src/graph/**"
  - "src/contracts/**"
  - "src/storage/**"
---

# Incremental queries

## Track every input through the query reader. {#tracked-inputs}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Evaluate against one immutable snapshot. Key each versioned query by canonical inputs. Record result fingerprints and forward and reverse dependencies. Keep filesystem reads at the snapshot boundary. Deduplicate concurrent requests, reject cycles and bound execution. Test cancellation during computation without publishing a partial result.

## Propagate only changed results. {#red-green}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Use Salsa-style red-green validation. Revalidate dependencies before reuse. Recompute when an input changes, replace the recorded dependency set even if the output stays green and stop downstream invalidation at equal result fingerprints. Test a branch switch that returns the same value and then change the newly selected input.

## Record absence and membership. {#negative-dependencies}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Track missing files, directory and glob membership, empty searches, resolver settings and implementation sets. Distinguish incomplete resolution from an empty answer. Add the first implementation without changing any previously read file and require reassessment of every dependent claim.

## Preserve warm and cold parity. {#parity}

Implements [Complete accounting](../../../../.contracts/evidence/CONTRACT.md#coverage).

Compare warm and cold runs for the same snapshot, policy and controlled external evidence. Require identical obligation identities, outcomes, findings and exit status. Ignore run IDs, timing and reuse attribution. Replay a two-file edit, deletion and rename. An identical fully verified repeat must require zero inference.

## Invalidate stale graph and status projections. {#projections}

Implements [Valid reuse](../../../../.contracts/evidence/CONTRACT.md#validity).

Include role assignments, graph issues and the bytes of bound topology inputs in the relevant query results or dependencies. Invalidate incompatible query versions. Verify the repository status summary against the current Git inventory and pack identities. Fall back to fresh discovery on uncertainty.

## Validate persisted query batches against their inputs. {#batch-reuse}

Implements [Valid reuse](../../../../.contracts/evidence/CONTRACT.md#validity).

Bind declared auxiliary inputs, including absences, to snapshot identity and status freshness. Reuse a persisted inventory or deterministic query batch directly only with matching revision inputs, implementation, policy, scope, mode and clause selection. Revalidate dependency edges across edits. Treat missing or damaged chunks as misses.
