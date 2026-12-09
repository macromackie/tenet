# Start

Tenet turns architecture and domain rules into executable contracts committed beside your code. A rule is one sentence called a clause, and a folder of clauses for one piece of code is a contract. Committed `.contracts/` folders establish one canonical shape that any engineer or agent can read without installing the CLI. When you run Tenet, each contract's keeper moves clauses onto the mechanical [verification ladder](./philosophy.md#the-verification-ladder), starting with deterministic scripts before falling back to blind-examined reading.

## Install

```sh
curl -fsSL https://tenet-contracts.com/install.sh | bash
tenet --version
```

To pin a release, use its path, such as `/v0.54.0/install.sh`.

Tenet also needs these on the machine:

- A sandbox for running checks. Linux needs bubblewrap 0.7 or later. macOS uses `sandbox-exec`.
- Optionally, `OPENROUTER_API_KEY`. Without it, clauses that a script settles still get a verdict. The rest are reported as unverified.

## The first five minutes

Run all commands from your project root.

### 1. Look at the home screen

```sh
tenet
```

The home screen calls no model and changes no file. In a project with no contracts it looks like this:

<!-- Screen copied from workspaces/core/test/fixtures/golden/home-empty.txt -->

```text
my-app   no contracts yet

  Tenet sorts this code into pieces, drafts a contract for each,
  and examines a keeper on planted bugs before trusting its verdicts.

  note  No sandbox tool is on PATH, and checks need one. Install bubblewrap 0.7 or later, or Docker.

  Nothing is under contract yet.   Next: tenet scan
```

The `note` line names anything missing from your machine. The last line names the next command.

### 2. Scan

```sh
tenet scan
```

Scan sorts your code into pieces, drafts one contract per piece, appoints a keeper for each and examines it. It also syncs any [pack](./packs.md) that applies. Drafted clauses are marked derived or observed, never stated. The report ends with what Tenet wrote:

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/scan.txt (last lines) -->

```text
  created  packages/billing/.contracts/refunds/CONTRACT.md                         drafted 3 clauses
  created  packages/billing/.contracts/refunds/assets/checks/refund-cap.test.mjs   check for a refund never exceeding its charge
  created  tenet.toml                                                              detected the pack typescript

3 clauses: 1 holds, 1 violated, 1 unverified   67% by script   $0.41   48.2s

  1 clause is violated on today's code.   Next: tenet fix refunds
```

Commit the new `.contracts/` folders and `tenet.toml`. They are ordinary files.

### 3. Look at the home screen again

<!-- Screen copied from workspaces/core/test/fixtures/golden/home.txt -->

```text
my-app   38 contracts   catches 81% of planted bugs   74% settled by script

  packages/billing/    function   ██████████   all hold
  packages/api/        boundary   ███████░░░   2 violated
  packages/importer/   mixed      ██░░░░░░░░   split proposed

  3 questions need you.   Next: tenet review
```

Each row is a folder. The bar shows the share of its clauses that hold.

### 4. Check a change

Edit some code, then run:

```sh
tenet check
```

<!-- Excerpt copied from workspaces/core/test/fixtures/golden/check-violated.txt (first lines) -->

```text
violated  api-timeouts: An explicit timeout of 0 disables the timeout.
    ╭─[packages/api/src/timeouts.ts:41:14]
 41 │   const ms = opts.timeout || DEFAULT_MS
    │              ──────────────────────────  0 falls through to the default
    ╰─
  observed  resolveTimeout({ timeout: 0 }) returned 30000, expected 0
  source    stated by @macromackie on 2026-11-30
  found by  script checks/zero-disables.test.ts
  fix       use ?? in place of ||            tenet fix api-timeouts
```

Read the report from top to bottom:

- The header names the broken clause, and the box shows the source line.
- `observed` shows what happened against what was expected.
- `source` names who wrote the clause, and `found by` names the check or reader.
- `fix` suggests the change and prints the next command.

Check looks only at contracts whose code changed. The exit code is 1 when a clause is violated and 0 when every clause holds. [Commands](./commands.md) lists all exit codes.

## Where to go next

- [Philosophy](./philosophy.md): the verification ladder, canonical convergence, explicit factoring, and minimal test suites.
- [Contracts](./contracts.md): what is in a contract and who may change each part.
- [Keepers](./keepers.md): what a keeper does and what to do when a clause is unverified.
- [Commands](./commands.md): the seven verbs, flags and exit codes.
- [Pull requests](./pull-requests.md): how check works on a change and in CI.
- [Packs](./packs.md): Tenet's own opinions and how to override them.
