# Tenet 1.2.0 contracts

Read the engineering standard, the relevant system guarantee and the local clauses for each affected workspace. These are acceptance requirements. A clause needs evidence before it can count as verified.

## L0 · Engineering

[Engineering](engineering/CONTRACT.md) defines the module graph, ownership, typing, effects, hazards and policy integrity across workspaces.

## L1 · System intent

- [Product](product/CONTRACT.md) limits commands and capabilities.
- [Evidence](evidence/CONTRACT.md) accounts for every obligation and binds conclusions to inputs.
- [Distribution](distribution/CONTRACT.md) defines the standalone executable and repository footprint.

## L2 · Workspace responsibilities

| Workspace | Contract | What to check |
| --- | --- | --- |
| Core | [Queries](../workspaces/core/.contracts/queries/CONTRACT.md) | Dependency tracking and cold parity |
| Core | [Verification](../workspaces/core/.contracts/verification/CONTRACT.md) | Mechanical evidence and isolation |
| Core | [Review](../workspaces/core/.contracts/review/CONTRACT.md) | Semantic decisions and follow-up |
| Core | [Commands](../workspaces/core/.contracts/commands/CONTRACT.md) | Startup, report formats and exit status |
| Web | [Documentation](../workspaces/web/.contracts/documentation/CONTRACT.md) | Executable reference and verified examples |

The directory containing `.contracts/` is the scope root for `governs`. Resolve projection links from the contract file.
