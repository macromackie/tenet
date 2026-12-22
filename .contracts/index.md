# Tenet v2 contracts

Start with [Engineering](engineering/CONTRACT.md) for allowed dependencies among the nine core modules, public entries, Effect 4.2.1, production limits, live-only execution, model freshness and runaway protection. `workspaces/core/test/hygiene.test.ts` checks source reachability, runtime dependencies, known retired-mode and budget-bypass patterns, test isolation and embedded skill sizes.

## System guarantees

- [Product](product/CONTRACT.md) defines the four commands, live LLM requirements for `check` and `ask`, change scope, rechecks and authority.
- [Evidence](evidence/CONTRACT.md) defines rows, delivery proof, supported verdicts, invalidation and durable history.
- [Distribution](distribution/CONTRACT.md) defines reproducible AOT builds, standalone qualification of the embedded worker and WASM, embedded standards and explicit adoption.
- [Verification](verification/CONTRACT.md) binds local and CI suites, including separate Pi and evaluation tests, to completed work, reproducible inputs, feedback targets and live eval settings.

## Workspace guarantees

| Workspace | Contract | Review question |
| --- | --- | --- |
| Core | [Inputs and impact](../workspaces/core/.contracts/queries/CONTRACT.md) | Which changes reopen a row? |
| Core | [Shared tools](../workspaces/core/.contracts/verification/CONTRACT.md) | What did each isolated probe establish? |
| Core | [Review](../workspaces/core/.contracts/review/CONTRACT.md) | Who may inspect evidence, delegate work, commit decisions and read history? |
| Core | [Commands](../workspaces/core/.contracts/commands/CONTRACT.md) | What does a caller see and which exit wins? |
| Web | [Documentation](../workspaces/web/.contracts/documentation/CONTRACT.md) | Do examples match the candidate binary? |

Resolve `governs` from the directory containing `.contracts/` and each `Implements` link from its document.
