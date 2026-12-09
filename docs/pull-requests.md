# Pull requests

Checking a change is the same act as reviewing it. `tenet check` asks every keeper whose code changed to review the diff. In a pull request, it also writes the result as Markdown.

## What check looks at

Check compares your working tree with a base. The base is the merge base of `HEAD` and the default branch. In a GitHub pull request run, it is the pull request's base commit. The changes are the diff from the base, plus untracked files that git does not ignore.

A contract is considered when a changed path matches its `governs` globs, or lies in the contract's own folder. Contracts are reported by scope depth, then scope path, then name.

- `tenet check packages/api` narrows the set to contracts that govern a file under that path.
- `tenet check refunds` selects that contract.
- `tenet check --all` considers every contract.

Every contract is also considered when there is no git repository or no base can be found. In CI, fetch full history so the base exists.

Each clause then gets a state. Scripts run first on the changed scope only, verifying invariants at the owning layer without booting the entire application in CI. A keeper reads code only when no script settles the clause.

Tenet reuses a cached verdict while the clause, its receipt entry, its governed files, and the deciding model stay unchanged. A cached verdict costs nothing.

## The pull request report

<!-- Screen copied from workspaces/core/test/fixtures/golden/pull-request.md -->

````markdown
```text
7 keepers reviewed this change
  ✓ 5 hold              4 by script, 1 by reading
  × 1 violated          refunds: "A refund never exceeds its charge"
  ? 1 behavior change   export() now throws on empty input. Intended?

  Changed clause, needs your approval:
    "0 means use the default"  became  "0 means no timeout"
  New code: 1 contract drafted for packages/api/src/export.ts
```

### Violations

```text
violated  refunds: A refund never exceeds its charge.
    ╭─[packages/billing/src/refunds/refund.ts:41:17]
 41 │   const cents = Math.ceil(amount);
    │                 ─────────────────  rounds up, so a refund can exceed its charge
    ╰─
  observed  refund(1000.5) returned 1001, expected at most 1000
  source    stated by @macromackie on 2026-11-30
  found by  script checks/refund-cap.test.mjs
  fix       round down                       tenet fix refunds
```

### Questions

- **api-export**: export() now throws on empty input. Intended?
  - `tenet review q-3fa9c1d2 y`: intended: update the clause
  - `tenet review q-3fa9c1d2 n`: not intended: restore the old behavior
````

The first block is the summary. Clauses that hold are counted, not listed. Each violation follows in its own code fence, with the same six rows you see in a terminal. Questions come last, each with the commands that answer it.

## What blocks and what asks

A violated clause is a finding. It sets exit code 1. Fix the code, or change the clause if a person decides the requirement moved.

A question asks a person. A behavior change means an observed clause failed, and the keeper cannot tell whether the change was intended. The clause is unverified with reason `behavior_changed`, never violated, and the exit code is 2. Answer with `tenet review <id> y` if the change was intended, or `n` to restore the old behavior.

The summary can also list a changed clause that needs your approval. Tenet never changes a stated clause. It changes a derived clause only with approval in the pull request, so the reviewer sees the old and new sentence side by side.

Tenet sets the exit code. What your CI does with code 2 is your workflow's choice.

## How an agent uses the output

1. Read the nearest `.contracts/` files for the paths you plan to touch. Committed contracts stay legible even when the `tenet` CLI is not installed.
2. Before editing, run `tenet ask <contract> "question"` if any rule is unclear. It never changes a contract.
3. After editing, run `tenet check --json` and read `contracts[].clauses[]`. Act on `state`, `reason` and `findings`. Each finding has a `path`, a `line` and a `fix` that has already been checked against the failing script.
4. Fix the code, not the contract. Never edit `receipt.json`, a case or a stated clause to get green.
5. Answer questions only when the person told you the intent. Otherwise leave them for `tenet review`.
6. Stop only at exit 0.

## Run it in CI

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- run: tenet check
  env:
    OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
```

Install `tenet` first, as in [Start](./README.md#install). When `GITHUB_STEP_SUMMARY` is set, `tenet check` appends the Markdown report to it. When `TENET_COMMENT_FILE` is set, it writes the report there. The published action posts that file as one comment and updates it in place on each push.

Without `OPENROUTER_API_KEY`, clauses settled by script still get verdicts. The rest are unverified with reason `no_model`.

Checks need a sandbox. On a runner without bubblewrap, set `TENET_SANDBOX_IMAGE` to run them in Docker.
