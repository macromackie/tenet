# Tenet

Tenet turns architecture and domain rules into executable contracts for low-entropy codebases. A rule is one sentence called a clause, and a folder of clauses for one piece of code is a contract. Committed `.contracts/` folders establish one canonical shape that any engineer or agent can read with zero CLI installed. When you run Tenet, each contract's keeper checks clauses down a [verification ladder](docs/philosophy.md#the-verification-ladder)—settling as many as possible with deterministic scripts before falling back to blind-examined reading.

## Install

```sh
curl -fsSL https://tenet-contracts.com/install.sh | bash
tenet --version
```

Tenet ships as a single self-contained binary and needs a sandbox for checks: bubblewrap 0.7 or later on Linux, `sandbox-exec` on macOS. Set `OPENROUTER_API_KEY` to let keepers read. Without it, clauses that a script settles still get a verdict, and the rest are unverified. See [Start](docs/README.md).

## Commands

```sh
tenet                                   # Show the map and what needs you
tenet scan                              # Draft contracts, appoint and examine keepers, sync packs
tenet check                             # Ask every keeper whose code changed whether its contract holds
tenet fix refunds                       # Repair violated clauses with patches every affected keeper accepts
tenet review                            # Walk the open questions, or answer one
tenet require "Retries stop after three attempts." packages/api
tenet ask refunds "Can I round refunds to the nearest cent instead of down?"
tenet improve                           # Run the whole loop on the weakest piece first, within a budget
```

The only flags are `--all`, `--json`, `--budget`, `--time-limit` and `--private`. The exit code is 0 when every clause holds, 1 when a clause is violated, 2 when a clause is unverified or a question is open, 3 when Tenet itself failed, and 130 when the command was cancelled (finished work is kept).

## Contracts

A contract is a folder `.contracts/<name>/` with a `CONTRACT.md`. Every second-level heading is one clause. Everything Tenet generates for the contract, such as checks, exam cases and the receipt, lives in its `assets/` folder and is committed.

```text
packages/billing/
  .contracts/
    refunds/
      CONTRACT.md
      assets/
        checks/
        cases/
        notes.md
        questions.json
        receipt.json
```

## Packs and skills

The binary embeds the TypeScript, Python and Rust packs in [packs/](packs). `tenet scan` syncs the pack contracts that apply into your project's `.contracts/`, so you never copy one by hand. [AUTHORING.md](packs/AUTHORING.md) explains how a pack contract is written. Every clause must pass its own exam, so run a pack's tests from its folder after a change:

```sh
cd packs/typescript
bun test tests/*.test.mjs
```

[skills/](skills) holds five agent skills for working with Tenet. Copy any skill folder into your repository's `.agents/skills/`. Each folder carries the MIT license as `LICENSE.txt`.

- [tenet](skills/tenet/SKILL.md): check code against `.contracts/`, fix violations, ask keepers, and answer questions.
- [tenet-contract-curation](skills/tenet-contract-curation/SKILL.md): author, split, and scope clauses in `.contracts/<name>/CONTRACT.md`.
- [tenet-code-curation](skills/tenet-code-curation/SKILL.md): refactor modules for canonical convergence, clear ownership, and explicit factoring.
- [tenet-architecture-curation](skills/tenet-architecture-curation/SKILL.md): design boundaries, data flow, recovery, and observability across the four piece kinds.
- [tenet-test-curation](skills/tenet-test-curation/SKILL.md): climb the verification ladder, keep suites minimal, and remove temporary refactoring locks.

## Documentation

- [Start](docs/README.md): install, scan and run a first check.
- [Philosophy](docs/philosophy.md): the verification ladder, canonical convergence, explicit factoring, and minimal test suites.
- [Contracts](docs/contracts.md): the folder, file and clause format, and who may change each part.
- [Keepers](docs/keepers.md): what a keeper does, the gate, and each unverified reason.
- [Commands](docs/commands.md): the seven verbs, flags, exit codes and environment variables.
- [Pull requests](docs/pull-requests.md): how check picks what to check, and the pull request report.
- [Packs](docs/packs.md): Tenet's built-in contracts, how sync works, and the order of authority.
- [CLI reference](docs/reference/cli.md): generated from the command model, also as [JSON](docs/reference/cli.json).

The same pages are at [tenet-contracts.com/docs](https://tenet-contracts.com/docs).

## Build

Tenet is written in TypeScript and compiled into one standalone binary with Bun 1.4.5.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run typecheck
bun test ./test --timeout 30000
bun run build
```

`bun run build` regenerates the embedded packs from `packs/` and compiles `bin/tenet` with `--bytecode --format=esm --no-compile-autoload-dotenv --no-compile-autoload-bunfig`. If you use `mise`, run `mise run check` to run typecheck, lint, sharded tests, and pack self-tests.

## Package boundaries

[package-boundaries.json](package-boundaries.json) declares package ownership and allowed dependencies.

Run the package check from a source checkout with Python 3.14 or later and `uv`:

```sh
shasum -a 256 --check .checks/package-boundaries/SHA256SUMS
uv run --locked --script .checks/package-boundaries/check-package-boundaries.py --root . --config package-boundaries.json
```

[MIT](LICENSE).
