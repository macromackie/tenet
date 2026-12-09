# Philosophy

Codebases drift when changes invent layouts, mix side effects into logic, or add brittle tests. Tenet counters drift with four principles.

## The verification ladder

Verify invariants at the lowest mechanical rung. Rungs 1–3 and blind-examined [keepers](./keepers.md) ship today; Rungs 4–5 are proposed, codebase-owned paths.

```text
Rung 5  TLA+ / Quint / Lean 4 proofs   machine   [proposed] ┐ Codebase-
Rung 4  Deterministic simulation       machine   [proposed] ┘ owned
───────────────────────────────────────────────────────────
Rung 3  Property-based tests           function  [shipped]  ┐ Offline
Rung 2  Sandboxed check scripts        boundary  [shipped]  │ ratchet
Rung 1  Compiler types, lints, AST     package   [shipped]  ┘
Beside: Blind-examined keepers read semantic clauses until scripts replace them.
```

`tenet` runs sandboxed scripts, not built-in formal-proof engines. Start with a `CONTRACT.md` clause, earn a Rung 2 script, and promote structural rules into types or abstract syntax tree (AST) checks.

## One right way

- **Canonical convergence.** Root contracts, package `.contracts/`, and [packs](./packs.md) converge engineers and agents on one layout.
- **Zero-tool legibility.** Read plain-Markdown `CONTRACT.md` files without installing `tenet` or an API key.
- **Human authority.** Stated clauses record author and date; keepers route ambiguity to `tenet review`.

## Explicit factoring

Parallel agents collide on hidden globals and clocks. Tenet sorts code into four hermetic kinds (`function`, `machine`, `boundary`, `package`) for independent edits; mixed modules get a split proposal.

## Minimal suites and refactoring locks

- **Prove at the owning layer.** Test pure logic on `function` pieces and transitions on `machine` pieces.
- **No browser boots for domain logic.** Reserve browsers for layout checks, never business rules.
- **Require rewrite immunity.** Checks pass on equivalent rewrites and assert observable behavior, not private helpers.
- **Use temporary refactoring locks.** Pin behavior during a split, then delete the scaffolding:

```text
┌──────┐   ┌──────────┐   ┌────────┐   ┌────────┐
│ lock │──▶│ refactor │──▶│ verify │──▶│ delete │
└──────┘   └──────────┘   └────────┘   └────────┘
pin code     4 kinds       tenet check   drop locks
```
