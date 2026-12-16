---
id: engineering
kind: package
owner: tenet
governs:
  - "workspaces/*/src/**"
  - "workspaces/*/test/**"
  - "workspaces/core/build.ts"
  - "workspaces/core/package.json"
  - ".contracts/**/CONTRACT.md"
  - "workspaces/*/.contracts/**/CONTRACT.md"
  - "tenet.toml"
---

# Engineering standard

## Keep the core dependency graph acyclic. {#module-dag}

Use exactly nine modules under `workspaces/core/src/`. The table runs from inputs to consumers. A module may import only the listed public entries. Keep `main.ts` limited to bootstrapping `cli`.

| Module | Allowed direct dependencies |
| --- | --- |
| snapshot | none |
| graph | snapshot |
| contracts | snapshot, graph |
| sandbox | snapshot |
| tools | snapshot, graph, contracts, sandbox |
| check | snapshot, graph, contracts, tools |
| review | snapshot, graph, contracts, tools, check |
| storage | snapshot, check, review |
| cli | snapshot, graph, contracts, sandbox, tools, check, review, storage |

Resolve aliases, re-exports, dynamic and type-only imports. Reject undeclared edges, cycles and extra modules. A transitive path grants no direct edge.

## Expose one public entry point per module. {#entry-points}

Name public values and types in each module’s `index.ts`. Keep other files private across module boundaries. Define each type with its owner. Supply later services through interfaces at composition time in `cli`. Test an import through an alias to a private file.

## Give each responsibility one owner. {#cohesion}

Keep state, transitions and cleanup together. Trace a feature from its declaration to its implementation and focused test. Remove forwarding layers, duplicate paths and obsolete examples. Keep helpers beside their callers and general-purpose `utils/`, `common/`, `shared/` and `types/` directories out of the graph.

## Keep every core source reachable. {#source-reachability}

Require a path from `src/main.ts`, `src/index.ts` if present, or `src/review/codemode-worker.ts` to every `.ts` file under `workspaces/core/src/`. Follow imports and re-exports, including type-only and dynamic imports. A test or build script cannot make a source reachable.

## Declare only runtime dependencies that core uses. {#runtime-dependencies}

For each entry in `workspaces/core/package.json` under `dependencies`, import the package or a subpath at runtime from `src/` or `build.ts`. Test imports and type-only references do not count.

## Keep retired modes out of core. {#retired-modes}

Exclude `--mechanical`, `TENET_ALLOW_REVIEW` and `eval-offline` from all files under `workspaces/core/src/`.

## Register each test suite independently. {#test-isolation}

Never import another `*.test.ts` file from a `*.test.ts` file under a workspace’s `test/` directory. Put shared fixtures and helpers in ordinary modules so each shard registers only its own tests.

## Bound embedded review instructions. {#skill-size}

Limit each `workspaces/core/src/review/skills/*.md` file to 2,048 bytes.

## Keep production code within the size ceilings. {#ceilings}

Limit each production file to 300 lines and each function or method to 50 lines. Measure every eligible subject. Split oversized work by responsibility. Test both boundaries and the first line over each limit.

## Validate external values before use. {#strict-types}

Enable TypeScript strict mode and `noUncheckedIndexedAccess`. Reject implicit or explicit `any` and unchecked assertions. Decode unknown inputs and encode external values with Effect 4.2.1 `Schema`. Give each module a closed union of `Data.TaggedError` classes for expected failures. Exercise malformed input at each public boundary.

## Make effects explicit. {#explicit-effects}

Use strict Effect 4.2.1 in core, evals and web build tooling. Keep `workspaces/web/src/playback.ts` dependency-free DOM code. Answer help and version before constructing a `Layer`.

Return `Effect<A, E, R>` for effects and fallible work. Declare capabilities with `Context.Service` and supply only required services through `Layer`. Confine raw promises and exceptions to small adapters at the I/O boundary.

Tie acquisition and cleanup to an Effect `Scope` with `Effect.acquireRelease`. Use scoped fibers, `Effect.forEach`, `Semaphore` and `Deferred` for bounded concurrency and `Schedule` for retries. Verify cleanup on success, failure and interruption under load.

Connect `Effect.fn` and `Tracer` spans with structured `Logger` events and `Metric` measurements through cleanup. Record time, usage and terminal outcome. Enable OTLP via `effect/observability` only for a configured endpoint. Test offline tracing without network calls.

## Contain exceptional operations behind one safe entry. {#hazards}

Confine each hazard to `unsafe/` or `unsafe_/`. Mark it with `⚠ HAZARD`. Declare its ID, path, rule, owner, safe entry, reason and removal condition in `[[hazard]]`. Reject outside copies, other direct callers, public re-exports, stale allowances and hazardous canonical examples. Test containment and failure.

## Validate the policy that governs an edit. {#policy-integrity}

Require unique contract IDs, stable clause anchors, resolvable acyclic projections and valid check bindings. Validate scope independently of projection and evidence. Include all shared policy text when evaluating a clause. Reject a nominated example that is missing, outside its owner, fails applicable checks or lacks its declared public shape.
