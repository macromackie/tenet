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
scopes:
  module-dag: ["workspaces/core/src/**", "workspaces/core/test/{effect-standard,hygiene}.test.ts"]
  entry-points: ["workspaces/core/src/**", "workspaces/core/test/effect-standard.test.ts"]
  source-reachability: ["workspaces/core/src/**", "workspaces/core/test/hygiene.test.ts"]
  runtime-dependencies: ["workspaces/core/{src/**,build.ts,package.json,test/hygiene.test.ts}"]
  model-freshness:
    - "workspaces/core/{src,test}/{review,check}/**"
    - "workspaces/core/src/cli/{review,definitions,help}.ts"
    - "workspaces/evals/**"
  fallback-budgets:
    - "workspaces/core/{src,test}/{review,check}/**"
    - "workspaces/core/src/cli/{review,definitions,help}.ts"
    - "workspaces/evals/**"
  review-progress:
    - "workspaces/core/{src,test}/{review,check,tools}/**"
    - "workspaces/core/src/cli/{check,progress,review}.ts"
  test-isolation: ["workspaces/*/test/**", "workspaces/evals/src/**"]
  skill-size: ["workspaces/core/src/review/skills/*.md", "workspaces/core/test/hygiene.test.ts"]
  ceilings:
    - "workspaces/*/src/**"
    - "workspaces/core/build.ts"
    - "workspaces/core/test/{contracts,tools,graph}/**"
  policy-integrity:
    - "**/.contracts/**/CONTRACT.md"
    - "tenet.toml"
    - "workspaces/core/{src,test}/{contracts,graph,tools,check}/**"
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

## Keep retired offline modes and zero-budget bypasses out of the repository. {#retired-modes}

The hygiene test checks a subset of these prohibited interfaces and bypasses. Exclude `--offline`, `--mechanical`, `TENET_ALLOW_REVIEW`, `eval-offline`, `offline-dev`, `inputs.live`, `--mode offline`, `--live`, `sk-or-test-`, `TENET_MAX_TOKENS=0`, `TENET_MAX_USD=0` and `TENET_MAX_WALL_MS=0` across `workspaces/`, `scripts/`, `mise-tasks/` and `.github/workflows/`.

Tenet `check`, `ask` and evaluation plans require live OpenRouter access with `OPENROUTER_API_KEY` and strictly positive token, USD and wall-clock limits. During live review, start approved required probes alongside the coordinator. Route reviewer requests for probes and scripts through the same shared service. Never expose an independent offline review pipeline. Fast unit tests of graders and core internals use in-process dependency injection only. Never add a CLI flag, workflow toggle or zero-budget bypass.

## Keep core defaults and evaluation models current. {#model-freshness}

Configure only two production roles. Default `TENET_COORDINATOR_MODEL` to `openai/gpt-6.1-terra:medium` for review and follow-up answers. Default `TENET_WORKER_MODEL` to `meta/muse-ember-1.1:low` for all child assignments and maintenance judgments. An explicit worker effort suffix pins effort and disables discretionary increases. Bind the effort policy and effective assignment effort to recovery and evidence reuse.

Pin the coordinator, follow-up answers, coding and repairs to `openai/gpt-6.1-terra:low` and workers to `meta/muse-ember-1.1:low` in routine evals. Reserve other models for explicit comparisons. Never select `gpt-5.4-mini` or `gpt-5.4-nano` as defaults, controls or fallbacks.

Review the catalog monthly and whenever a relevant model ships or retires. Compare live quality, completion, latency and cost on matched inputs. Record the date, resolved IDs by role and reasons to keep or replace them. Update defaults, eval settings, tests and guidance together when a better model qualifies. Preserve historical run identities.

## Reserve generous limits for runaway protection. {#fallback-budgets}

Default local checks and answers to `TENET_MAX_USD=25`, `TENET_MAX_TOKENS=200000000` and `TENET_MAX_WALL_MS=900000` (15 minutes). Allow 8,192 calls, 1,024 spawns and 96 concurrent requests. Qualify these limits on representative large reviews. Protect calls, tokens and spend for independent confirmation and coordinator acceptance of delegated decisions.

Size each eval stage and its enclosing plan with room above measured usage on successful runs, including concurrent delegations, retries, challenges and finalization. Never use a latency target as a cutoff or a tiny stage allowance to limit normal work.

Honor explicit caller caps. Count settled usage plus active and unresolved reservations against the run limit exactly once. Exercise both a delegated review that finishes and exhaustion that stops new work and records gaps.

For evals, require authenticated inline billing receipts from the runner’s OpenRouter transport. Record provider usage and cost reported when the request finishes. Settle the charge and release unused funds immediately. Release the full reservation on proof of no dispatch. If final usage is missing or receipts conflict, retain the full reserved amount and withhold credit until resolved.

## Run independent work concurrently. {#parallel-work}

Bound concurrency and verify independent jobs, repositories and eval arms overlap even when the first task stalls. Preserve seeded pair order and successive edits of one history.

Use one event-driven scheduler across eval tracks. Start a ready stage when a worker is available and both the provider allowance and remaining run cap cover its reservation. Reserve both budgets atomically. Reconsider all ready work on settlement, completion or cancellation. Never block eligible stages behind proportional track shares or batch boundaries.

Release worker permits before secondary `/api/v1/generation` audits. Run these asynchronously in a separate bounded queue. Stall a lookup and verify unrelated stages can start and settled work can publish without waiting for indexing.

After live admission and replay checks, overlap `--all` maintenance scoring with semantic review. Assign one tool-free worker judgment per sampled criterion. Validate it against the frozen evidence and counterevidence, then seal one result. Missing or unsupported judgments leave gaps. Scores cannot settle rows or change exits.

Share the run budget. Maintenance work yields to required review. Reserve capacity for independent confirmation and finalization. A fresh worker must confirm each proposed behavioral blocker from primary evidence without seeing the original verdict or narrative.

On warm rechecks, narrow invalidation only for provably path-local diffs. Revalidate the comparison and history seal, both file identities or absence, modes, renames, diff algorithm and observed hunks. Keep whole-snapshot dependencies for unrestricted listings or uncertain resolution. Verify that an unrelated edit preserves a valid pass and a transitive change reopens it.

Build the reverse caller index from imports. Keep method dependencies within the enclosing class or interface’s file-level caller analysis. Never treat a method name as an independent global symbol. Narrow caller impact by symbol only when syntax and dependency evidence permit it. Widen on ambiguous imports, side effects or parse errors. Test ordinary comments, directive comments, unrelated re-exports, ambiguous imports and changed methods.

Index archived evidence and deliveries without skipping any consultation’s original manifest or trust checks.

## Minimize model turns without losing evidence. {#review-progress}

Keep OpenAI `prompt_cache_key` active on OpenRouter requests and stable across compatible prefixes. Give coordinators and workers compact pointers to claims, clauses, changes and required probes so they can request verified, citable excerpts on demand. Keep full evidence available by reference. Batch independent required and reviewer-requested probes and share identical targets. Inspect the outgoing request and count actual launches.

Force a batch deadline after a worker commits `report({final:false})`. Never discard that progress. Preserve proposals and evidence for coordinator validation, retain confirmed findings and mark unfinished claims as gaps. A partial report alone cannot settle a row.

## Register each test suite independently. {#test-isolation}

Never import another `*.test.ts` file from a `*.test.ts` file under a workspace’s `test/` directory. Put shared fixtures and helpers in ordinary modules so each shard registers only its own tests.

Never pass positive `tokensPerSecond` to `fauxProvider` test streams outside cancellation tests. Never traverse gitignored directories such as `workspaces/evals/results/` during test scans. Prune before descent. Verify that adding ignored results leaves discovery and visited directories unchanged.

## Bound embedded review instructions. {#skill-size}

Limit each `workspaces/core/src/review/skills/*.md` file to 2,048 bytes.

## Keep production code within the size ceilings. {#ceilings}

Limit each production file to 300 lines and each function or method to 50 lines. Measure every eligible subject. Split oversized work by responsibility. Test both boundaries and the first line over each limit.

## Validate external values before use. {#strict-types}

Enable TypeScript strict mode and `noUncheckedIndexedAccess`. Reject implicit or explicit `any` and unchecked assertions. Decode unknown inputs and encode external values with Effect 4.2.1 `Schema`. Give each module a closed union of `Data.TaggedError` classes for expected failures. Exercise malformed input at each public boundary.

## Make effects explicit. {#explicit-effects}

Use strict Effect 4.2.1 in core, evals and web build tooling. Keep `workspaces/web/src/playback.ts` dependency-free DOM code. Answer help and version before constructing a `Layer`.

Return `Effect<A, E, R>` for effects and fallible work. Declare capabilities with `Context.Service` and supply only required services through `Layer`. Supply each service’s dependencies when constructing its layer. Confine raw promises and exceptions to small adapters at the I/O boundary.

Tie acquisition and cleanup to an Effect `Scope` with `Effect.acquireRelease`. Use scoped fibers, `Effect.forEach`, `Semaphore` and `Deferred` for bounded concurrency and `Schedule` for retries. Verify cleanup on success, failure and interruption under load.

Connect `Effect.fn` and `Tracer` spans with structured `Logger` events and `Metric` measurements through cleanup. Record time, usage and terminal outcome. Enable OTLP via `effect/observability` only for a configured endpoint. Test local tracing with an in-memory span recorder without sending OTLP exports.

## Contain exceptional operations behind one safe entry. {#hazards}

Confine each hazard to `unsafe/` or `unsafe_/`. Mark it with `⚠ HAZARD`. Declare its ID, path, rule, owner, safe entry, reason and removal condition in `[[hazard]]`. Reject outside copies, other direct callers, public re-exports, stale allowances and hazardous canonical examples. Test containment and failure.

## Validate the policy that governs an edit. {#policy-integrity}

Require unique contract IDs, stable clause anchors, resolvable acyclic projections and valid check bindings. Validate scope independently of projection and evidence. Include all shared policy text when evaluating a clause. Reject a nominated example that is missing, outside its owner, fails applicable checks or lacks its declared public shape.
