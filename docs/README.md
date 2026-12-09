# Start

Tenet turns architecture and domain rules into `.contracts/` folders committed beside your code. Any engineer or agent reads them without installing `tenet`. Running `tenet` enforces them on the [verification ladder](./philosophy.md#the-verification-ladder).

```text
┌──────┐   ┌───────┐   ┌─────┐   ┌────────┐
│ scan │──▶│ check │──▶│ fix │──▶│ review │
└──────┘   └───┬───┘   └─────┘   └────────┘
               │ 1. Sandboxed scripts (offline, $0)
               │ 2. Blind-examined keeper reading
               ▼
  .contracts/<name>/CONTRACT.md   ████████░░ holds/violated
```

## Install

```sh
# Latest release
curl -fsSL https://tenet-contracts.com/install.sh | sh
tenet --version

# Pinned release
curl -fsSL https://tenet-contracts.com/v0.56.1/install.sh | sh
```

Linux needs bubblewrap 0.7+; macOS uses `sandbox-exec`. Set `OPENROUTER_API_KEY` for examined reading.

## Read next

| Guide                               | Covers                                               |
| ----------------------------------- | ---------------------------------------------------- |
| [Philosophy](./philosophy.md)       | Verification ladder, canonical shape, refactor locks |
| [Contracts](./contracts.md)         | `.contracts/` layout, sources, piece kinds, config   |
| [Keepers](./keepers.md)             | Script-first checks, blind exams, `tenet review`     |
| [Commands](./commands.md)           | Seven verbs, flags, exit codes                       |
| [Packs](./packs.md)                 | TypeScript, Python, Rust defaults and exemptions     |
| [Pull requests](./pull-requests.md) | Scoped diff checks and GitHub pull request reports   |
