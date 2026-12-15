---
id: engineering
kind: package
owner: tenet
governs:
  - "workspaces/*/src/**"
  - "workspaces/*/test/**"
  - ".contracts/**/CONTRACT.md"
  - "workspaces/*/.contracts/**/CONTRACT.md"
  - "tenet.toml"
---

# Engineering standard

## Keep the core dependency graph acyclic. {#module-dag}

Use exactly these twelve modules under `workspaces/core/src/`. Each row lists every permitted direct internal dependency. A transitive path grants no direct edge.

| Module | Allowed direct dependencies |
| --- | --- |
| kernel | none |
| snapshot | kernel |
| graph | kernel, snapshot |
| contracts | kernel, snapshot, graph |
| packs | snapshot, graph, contracts |
| evidence | kernel, contracts |
| storage | kernel, evidence |
| sandbox | snapshot |
| mechanical | kernel, contracts, evidence, sandbox |
| review | contracts, evidence |
| guide | graph, contracts, evidence |
| cli | guide, review, mechanical, storage, packs, evidence, contracts |

Compare resolved imports, including dynamic and type-only imports and re-exports, with the table. Reject cycles and undeclared edges. Keep `main.ts` limited to bootstrapping `cli`.

## Expose one public entry point per module. {#entry-points}

Name public exports in the module’s `index.ts`. Reject cross-module imports of private files, including imports through aliases. Keep each authoritative type with its owner. The CLI wires capabilities through those public interfaces.

## Give each responsibility one owner. {#cohesion}

Keep related state, transitions and cleanup together. The owner of an OS or I/O resource binds acquisition and release to an Effect `Scope` with `Effect.acquireRelease`. Verify cleanup on success, failure and fiber interruption. Trace a new feature from its declaration to its implementation and focused test. Remove forwarding layers, duplicate implementations and obsolete examples. Keep general-purpose `utils/`, `common/`, `shared/` and central `types/` directories out of the graph.

## Validate external values before use. {#strict-types}

Compile TypeScript in strict mode. Reject implicit or explicit `any` and unchecked assertions. Use Effect 4.2.1 `Schema` to decode unknown external data and encode outbound values. Model each module’s expected failures as a closed union of `Data.TaggedError` classes. Exercise malformed input at each public decoding boundary.

## Make effects explicit. {#explicit-effects}

Require strict Effect 4.2.1 in `workspaces/core`, `workspaces/evals` and the build tooling in `workspaces/web`. Keep `workspaces/web/src/playback.ts` as zero-dependency DOM code for the browser (about 1.6 KiB minified). Answer CLI help and version requests before constructing any `Layer`.

Return `Effect<A, E, R>` for effectful or fallible operations. Declare capabilities with `Context.Service` and supply only the required services through `Layer`. Keep repository reads, persistence, process execution and model calls at their owning boundaries. Confine raw promises and exception handling to minimal declared adapters.

Use structured concurrency with `Effect.forEach`, `Semaphore`, `Deferred` and scoped `Fiber` lifetimes. Use `Schedule` for retries and backoff. Exercise cancellation under load. Instrument operations with `Effect.fn` and `Tracer` spans, structured `Logger` events and `Metric` measurements. Correlate timing, cost where applicable and terminal outcome through cleanup. Enable OTLP export through `effect/observability` only with a configured endpoint. Verify offline tracing makes zero network calls.

## Make hazards repulsive to copy. {#hazards}

Confine exceptional operations to `unsafe/` or `unsafe_/`. Declare each `[[hazard]]` with ID, path, rule, owner, one safe entry, reason and removal condition. Mark the boundary with `⚠ HAZARD`. Reject outside copies, direct callers other than the entry, public re-exports, stale allowances and hazardous canonical examples. Require focused containment and failure tests.

## Validate the policy that governs an edit. {#policy-integrity}

Require unique contract IDs, mandatory stable clause anchors, resolvable acyclic projections and valid check bindings. Validate scope independently of projection and evidence. Reject a nominated example that is missing, outside its owner, mechanically invalid or inconsistent with its declared public shape.
