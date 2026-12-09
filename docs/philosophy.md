# Philosophy

Tenet turns architectural intent and domain invariants into executable contracts committed beside the code. Codebases accumulate entropy when every change invents a new layout, hides side effects, or piles brittle integration tests onto unfactored modules. Tenet counters that drift with four principles: a verification ladder, canonical convergence, explicit hermetic factoring, and minimal suites with temporary refactoring locks.

## The verification ladder

Verify every invariant at the lowest-cost mechanical rung that proves it, and escalate to Rungs 3–5 when risk demands it. Rungs 1–3 and blind-examined keepers ship today; Rungs 4–5 are proposed escalation paths owned by the codebase.

| Rung | Mechanism                                                              | Target piece    | Status   | What it proves                                                             |
| ---- | ---------------------------------------------------------------------- | --------------- | -------- | -------------------------------------------------------------------------- |
| 1    | Compiler types, lints, abstract syntax tree (AST), and boundary checks | `package`, any  | Shipped  | Invalid states, syntax errors, and forbidden imports fail statically.      |
| 2    | Targeted scripted contract checks (`assets/checks/`)                   | `boundary`, any | Shipped  | Deterministic behavioral assertions and round-trips hold inside a sandbox. |
| 3    | Property-based testing (PBT)                                           | `function`      | Shipped  | Pure logic obeys domain invariants across generated inputs.                |
| 4    | Deterministic simulation (Antithesis-style clocks and faults)          | `machine`       | Proposed | State transitions, retries, and recovery hold across seeded schedules.     |
| 5    | Formal specifications and proofs (TLA+, Quint, Lean 4)                 | `machine`       | Proposed | Critical protocols satisfy safety and liveness properties exhaustively.    |

The upper rungs draw on deterministic simulation and formal verification tools:

- **Antithesis** is an autonomous deterministic simulation testing platform that explores concurrency and fault schedules from reproducible seeds.
- **TLA+** (Temporal Logic of Actions) is a formal specification language for modeling concurrent and distributed state machines.
- **Quint** is an executable specification language built on TLA+ semantics for interactive model checking and simulation.
- **Lean 4** is an interactive theorem prover and dependently typed programming language for machine-checked mathematical proofs.

### Moving clauses onto the mechanical ladder

Not every invariant begins as a type or a script. When a semantic rule cannot yet be encoded statically, a blind-examined [keeper](./keepers.md) reads the code and reports violations only after passing an exam against planted bugs and equivalent rewrites.

As a contract matures, move clauses off examined reading onto the mechanical ladder:

1. Start with a plain-English stated clause in `CONTRACT.md` so the rule governs every change immediately.
2. Let the keeper write a sandboxed check script (Rung 2) and pass its blind exam, eliminating model calls on later runs.
3. Promote recurring structural clauses into compiler types, lints, or static AST checks (Rung 1) so violations fail during editing.
4. Escalate pure `function` invariants to property-based tests (Rung 3) and critical `machine` protocols to codebase-owned deterministic simulation or formal specs (Rungs 4–5).

This ratchet moves verification off probabilistic reading and onto deterministic scripts. As more clauses earn script checks, `tenet check` settles them offline at zero model cost.

## One right way: canonical convergence and zero-CLI legibility

Five engineers or five autonomous agents implementing the same feature should converge on one structure. Arbitrary choice—three error formats, four module layouts, two async paradigms—forces every reader and agent to reverse-engineer local habits before writing a line.

Tenet removes arbitrary choice with committed `.contracts/` folders:

- **One canonical pattern per layer.** Root contracts set repository-wide rules, and package-local `.contracts/` folders state domain invariants at the narrowest useful scope.
- **Zero CLI required to read.** Every `CONTRACT.md` is plain Markdown with declarative one-sentence clauses. Any engineer or agent can open `.contracts/` and follow the canonical design without installing the `tenet` binary or holding an API key.
- **Explicit human authority.** Stated clauses record who chose a rule and when. Keepers enforce stated clauses without editing them and route ambiguity to `tenet review` instead of inventing a silent compromise.

Language [packs](./packs.md) apply the same discipline across TypeScript, Python, and Rust. Syncing a pack applies one shared baseline across matching files, and any exception must be declared explicitly in `tenet.toml`.

## Explicit, hermetic factoring for parallel agents

Parallel agents collide when modules share hidden globals, ambient clocks, implicit environment lookups, or sprawling service containers. Tenet applies the hermeticity model of **Bazel**—a build system that requires every target to declare its exact inputs and dependencies—directly to source architecture.

Tenet classifies every file or folder into one of four piece kinds:

- **`function`**: pure logic with declared inputs, deterministic outputs, and zero hidden state or I/O.
- **`machine`**: explicit state transitions that receive clocks, random seeds, and external effects as arguments.
- **`boundary`**: thin adapters that own network, storage, process, or environment interaction and validate untrusted data once at the edge.
- **`package`**: a folder with one declared public surface and explicit dependency rules.

### Why mixed code stalls parallel work

Code that mixes pure decisions with I/O or hidden state appears as `mixed` on the `tenet` map with a proposed split. A mixed module forces an agent to read transport plumbing, environment parsing, and business rules together, and it prevents deterministic checks from isolating domain logic.

When pieces stay hermetic, parallel agents edit independent folders at the same time. Each agent reads only the contracts, inputs, and checks for its piece, and boundary contracts reject unapproved cross-folder imports before review.

## Minimal suites and temporary refactoring locks

Tests exist to prevent consequential regressions, not to mirror implementation structure. Bloated test suites stretch feedback loops from milliseconds to minutes, fail on harmless rewrites, and pressure teams to skip checks.

Four practices keep verification deterministic and durable:

1. **Prove guarantees at the lowest owning layer.** Check pure invariants with property-based tests on `function` pieces and lifecycle invariants with deterministic simulation on `machine` pieces. Repeat a check at a higher integration layer only when the wiring itself can fail independently.
2. **Reject full-app browser boots for domain logic.** Never boot a web stack or run Playwright in continuous integration (CI) to verify business rules or state transitions. Reserve browsers for local layout inspection and small smoke checks on published artifacts.
3. **Require rewrite immunity.** Tenet's exam rejects any contract check that fails on an equivalent rewrite of the same behavior. Apply that same standard to unit tests: assert observable outputs and protocol invariants, never private helper calls or exact log prose.
4. **Use temporary refactoring locks.** Protect risky structural changes without growing the permanent suite.

### The refactoring lock cycle

When restructuring legacy or `mixed` code into explicit pieces, run four steps:

1. **Lock**: write temporary characterization tests that pin the observable behavior you must preserve.
2. **Refactor**: split the implementation into `function`, `machine`, `boundary`, and `package` pieces.
3. **Verify**: run the temporary locks alongside the permanent suite and `tenet check` until every invariant holds.
4. **Delete**: remove the temporary characterization tests before committing.

Permanent suites stay focused on durable invariants; temporary locks guard migrations and disappear when the migration ends, so codebase entropy decreases with every refactor.

## Where to go next

- [Contracts](./contracts.md): `.contracts/` layout, clause syntax, piece kinds, and source authority.
- [Keepers](./keepers.md): script-first execution, blind exams, and unverified reasons.
- [Packs](./packs.md): canonical TypeScript, Python, and Rust shapes out of the box.
- [Pull requests](./pull-requests.md): how `tenet check` scopes verification to changed contracts in CI.
