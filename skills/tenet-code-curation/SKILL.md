---
name: tenet-code-curation
description: Refactor or review implementation for clear ownership, focused modules, and consistent conventions during development and before committing.
license: MIT
---

# Code curation

Optimize for canonical convergence ("one right way") and explicit, non-magical factoring. Five agents implementing the
same behavior should arrive at the same module layout, inputs, and error shape. Borrow the hermeticity discipline of
the Bazel build system—declare every input, clock, and dependency explicitly with zero ambient globals—so parallel
agents can edit independent modules without hidden coupling. Make behavior understandable with a small amount of local
context. When running Tenet CLI commands alongside these steps, use Tenet 0.50.0 or later.

## During development

Read the nearest `.contracts/` files first (even without the CLI installed) and follow one representative call from
entry point to result. Identify who owns state, external effects, errors, and cleanup before moving code. Apply this
workflow to touched code and related callers; a broad cleanup request can justify a wider pass.

Before adding a rule or instruction for a recurring failure, identify its owner: implementation, an executable check,
a contract clause, missing context, or an agent decision. Ask which plausible mistake the new guidance prevents
and why existing guidance misses it. Fix that cause; consolidate instructions that lead to the same decision.

Make local control flow readable first. Use named steps and explicit branches for asynchronous work, retries, and
lifecycle decisions. Separate logical phases with blank lines. Keep related statements together. Slight verbosity
is useful when it makes ownership, units, or sequencing visible; do not expand straightforward expressions by habit.

Extract each coherent responsibility into one of the four verifiable piece kinds. Pull pure calculations into `function`
pieces with zero I/O or ambient clocks, and isolate stateful transitions in `machine` pieces with explicit state and
injected time or effects. Keep external I/O in thin `boundary` adapters, and expose one narrow public surface per
`package`. Keep
state with operations that protect its invariants. Prefer a module or nested folder until a package boundary provides a
concrete benefit. Use the optional tenet-architecture-curation skill for ownership, package boundaries, data flow, and
recovery.

Push generic runtime, agent, transport, or sandbox plumbing down into reusable subsystems and established libraries
rather than maintaining a second implementation beside domain code. Keep local helper inputs and results explicit, and
expose only what callers need.

## Before committing

Read the changed code as a caller. Can its inputs, effects, result, and failure path be understood without following
several forwarding helpers? Delete dead code, unused flags or environment variables, stale comments, redundant wrappers,
speculative options, compatibility shims, and superseded notes in the same commit; Git history is the archive, so never
leave `archive/` folders or "History" disclaimers in `HEAD`. Hold one shared lint, format, and typecheck bar across
workspaces—declaring any exception explicitly in `tenet.toml`—plus one async and lifecycle paradigm per runtime and one
canonical pattern per layer.
Keep one execution path and consistent names, layout, error handling, and package commands across the affected area.
Inspect nearby implementations before introducing a new pattern; reuse the convention or update its affected callers.

Review large files for mixed responsibilities. Split a file along its responsibilities, never through the middle of
one lifecycle, and follow the file and function length limits and the file roles that the project's contracts declare,
such as the packs' `typescript-function-shape` and `typescript-module-structure`. Keep trivial glue inline. Choose visibility deliberately; a new helper need not become public.

Update contracts when this task authorizes changing conventions. Put concrete ownership and dependency rules at the
narrowest useful scope, inherit shared rules, and update affected callers, READMEs, exports, and indexes together.
Do not create a contract for every helper or repeat shared rules in every folder.

Use the optional tenet-test-curation skill to verify refactors and curate retained checks. For risky structural
changes, use temporary refactoring locks (`lock -> refactor -> verify -> delete`): characterize existing behavior with
temporary tests, complete the refactor, verify invariants hold, and delete the temporary scaffolding before committing
so the retained suite stays minimal. In a behavior-preserving refactor, preserve sequencing, cancellation, retry
budgets, and serialized formats. For an intentional redesign, identify the behavior being replaced and update its
consumers and verification together. Run the affected checks required by the repository instructions. Report the
behavior verified and any remaining uncertainty; formatting alone does not establish a good boundary.

Before finishing, reconcile the consequences of the change. Search for renamed or retired concepts through callers,
exports, options, dependencies, fixtures, and guidance; remove superseded paths and update their consumers together.
Keep implemented behavior in source and checks, requirements in contracts, decisions and evidence in context, workflows
in skills, and commands in owning docs. Link to each owner instead of repeating it. Investigate disagreements before
choosing which side to change; a code defect does not justify rewriting its requirement.

For a meaningful boundary change, start again from the repository entry point. Can the next reader find the owner,
trace the execution and authority, locate the relevant check, and distinguish the current design from a proposal?
Fix the particular gap. Use a short read-through and focused spot checks for routine curation; reserve controlled evals
for changes to model behavior or claims that need them. No additional agent or evaluation framework is required.

Ask what became clearer to understand and what can now be removed. Scope this pass to affected behavior; an unchanged
document needs no edit. These are review prompts, not required reports, deletion quotas, or complexity scores.

Read [Rust](references/rust.md) or [TypeScript](references/typescript.md) for language-specific examples.
