---
name: tenet-architecture-curation
description: Design or review ownership, package boundaries, data flow, recovery, and observability when changing how parts of the system work together.
license: MIT
---

# Architecture curation

Design for low-entropy canonical convergence ("one right way") across four verifiable piece kinds: `function`,
`machine`, `boundary`, and `package`. Choose the minimal structure that makes ownership, effects, and failure behavior
explicit so parallel agents can work in independent folders without hidden coupling. Apply this workflow to the
affected system; an ordinary implementation task does not require a repository-wide redesign. When running Tenet CLI
commands alongside these steps, use Tenet 0.50.0 or later.

## Choose the target before the migration

Design for the global maximum: given today's requirements, what is the smallest complete system we would build from
scratch? Start with observable behavior, authoritative data, ownership, and interfaces. Read applicable contracts and
separate real constraints—stored data, access guarantees, and supported consumers—from incidental folders, wrappers,
flags, and historical boundaries. Keep the core focused on its domain responsibilities and push generic runtime, agent,
transport, or sandbox plumbing down into reusable subsystems and established libraries. Challenge the model that makes a
requirement hard before adding another special case. Scale this reasoning to the task; a small fix may need only a
sentence, not a design document or a repository-wide rewrite.

Then trace an existing operation from entry point to result, including effects and recovery. Use the implementation
as evidence and migration input. Compare concrete alternatives by the decisions callers must make, independently
maintained state, and operational cost. More packages or a larger rewrite are not evidence of a better target.

Prefer focused modules and nested folders. Introduce a package when a current dependency, runtime, ownership, or reuse
boundary warrants it. Keep cohesive state transitions together. A small file is useful only if its responsibility is
understandable. See [boundaries and data](references/boundaries-and-data.md).

## Design the flow

Apply Bazel-style hermeticity to module boundaries, declaring explicit inputs and dependencies for each target. Give
each boundary explicit inputs, results, and failure semantics, with zero ambient globals, implicit clock reads, or
hidden environment lookups. Pass the data an operation needs rather than a whole application
context. Keep pure `function` decisions and explicit `machine` transitions separate from `boundary` adapters for
provider transport, storage, and terminal rendering. Use one authoritative state and derive reports from it. Validate
untrusted inputs at entry points; avoid repeated conversions and checks for invariants already established by types or
their owner.

Review the data model from its actual callers. Distinguish authoritative fields from derived values; look for
contradictory flags, optional fields that hide distinct outcomes, repeated conversions, and unused parameters.
Simplify the representation where it removes decisions from callers. See [boundaries and data](references/boundaries-and-data.md).

Design interruption and recovery alongside the happy path. Prefer operations that can safely repeat and state that
can explain what remains unfinished. Bound retries, concurrency, and deadlines. Durable infrastructure
is useful where work must survive disconnection; it is not required for every operation. See [recovery](references/recovery.md).

Make important transitions and failures inspectable without scattering logging through every helper. Keep correlation,
redaction, and diagnostic conventions consistent. See [observability](references/observability.md).

## Make the change complete

Choose the migration after the target is clear. Implement the delta without backwards-compatibility shims or aliases
when the task permits it; preserve actual data and update supported consumers explicitly. Do not keep an old path merely
to avoid changing callers, or add extension points for imagined requirements. If a staged cutover is necessary, give the
temporary path an owner and removal condition.

Update affected callers, configuration, commands, exports, documentation, and checks together. Delete superseded paths,
unused flags or environment variables, representations, dependencies, fixtures, and notes in the same commit; Git
history is the archive, so never leave `archive/` folders or "History" banners in `HEAD`. Explain any retained
alternative's current need. Hold one shared lint, format, and typecheck bar across workspaces—declaring any exception
explicitly in `tenet.toml`—plus one async and lifecycle paradigm per runtime and one canonical pattern per layer. Reuse established patterns, or
replace an inadequate convention across its affected callers. Keep useful language and runtime differences rather than
forcing identical implementations across languages.

When convention changes are authorized, record concrete ownership and dependency requirements in the nearest contracts.
The packs' `typescript-boundaries`, `python-boundaries` and `rust-boundaries` contracts already hold the shared rules
for declared dependencies and settings modules.
Inherit shared rules instead of copying them. Keep design rationale in the repository's context notes; neither research
nor a skill silently establishes new repository requirements.

Use the optional tenet-code-curation skill for local readability and the optional tenet-test-curation skill for
verification. Exercise the affected flow, including the relevant failure or restart path. Report what was verified;
architecture diagrams and passing type checks alone do not prove recovery works.
