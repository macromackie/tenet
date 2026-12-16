# Tenet 1.5.0

Tenet reviews a change against your repository’s contracts and adopted standards. It shows what broke, which evidence supports the finding and what still needs review. You make the edits.

## Review a change

```sh
tenet status src/providers/mail.ts
tenet check
```

Ask about a path before you create it. `status` explains who owns it, which imports are allowed and where to find a working example. Bare `tenet` shows repository health and the last check’s freshness. Both work without a model.

By default, `tenet check` compares your working tree with `HEAD`, including staged, unstaged and untracked source. Use `tenet check --base origin/main` for a PR or `tenet check --all` for a whole-repository audit. A clean working tree means there are no changes to review.

Each authored contract and each adopted standard rule gets one row. Required tools start alongside the `pi-durable` coordinator. It can review a small edit directly or delegate related contracts to parallel workers. A compiler error appears as soon as the tool confirms it. The coordinator still needs evidence for behavioral claims.

The terminal follows committed updates at up to 10 Hz. This example shows a worker tracing cancellation while the compiler reports a separate problem.

```text
Tenet  R42   HEAD → working tree                   00:04.1
3/4 settled   1 unaffected · 1 unchanged · 1 failed

  billing.invoices    unaffected
✓ mail.templates      unchanged since R41
✗ typescript@1#tsc    TS2322   src/providers/send.ts:42:9
… mail.delivery       W2 tracing cancellation
```

Once a second reviewer confirms the cancellation defect, the finding explains how to reproduce it.

```text
FAIL  mail.delivery#cancel                              R42/F7
      src/providers/mail.ts:84:5

      Cancelling during backoff still sends a second email.
      retry() checks the signal before sleeping. If the caller cancels
      during the wait, line 84 sends again before checking the signal.
      Check cancellation after the wait and before sending.

      Evidence  mail.ts:76–85 · send.ts:31–39 · confirmed by W3
      Ask       tenet ask R42/F7 "Did the worker check retries?"
```

## Fix and recheck

Edit the code and run `tenet check` again. The Git comparison still covers your whole change. Tenet also compares the frozen files with the last check, including earlier uncommitted edits.

| Row | Meaning |
| --- | --- |
| `unaffected` | The change cannot reach this contract. It received no new pass. |
| `✓ unchanged since R41` | A prior pass still covers the exact inputs. |
| `checking` | Work is open. A new caller can reopen a contract even when its own files stayed the same. |
| `inconclusive` | Evidence is missing. The report names the gap. |

Tenet validates BLAKE3 manifests covering full policy text, governed files, transitive dependencies and callers, generated inputs and tool receipts. An identical, complete, validated check takes zero LLM calls and preserves any failures. Use `tenet check --fresh` to force re-evaluation.

After edits the coordinator opens a linked session with at most 4,000 tokens of prior context. It can fetch exact hunks and worker observations on demand. Consequential fixes get independent verification before the reviewer sees the earlier verdict.

## Ask about evidence

```sh
tenet ask R42
tenet ask R42/F7 "What did the worker see during the wait?"
tenet ask 'mail.delivery#cancel' "Would cancelling the timer suffice?"
```

Use the IDs from your run. Answers cite recorded observations, including child sessions before compaction. A follow-up can fork a read-only conversation. It cannot rerun commands or change the verdict.

Keep `.tenet/v2/` private and out of Git. It holds frozen manifests, reports, coordinator and child JSONL sessions, tool calls, excerpts and output. Deleting it removes local history and reuse. You can still run a new check.

## Adopt standards

```sh
tenet sync --dry-run
tenet sync
```

Review the preview for conflicts, missing coverage and size debt before applying it. Only `sync` updates `tenet.toml`. It preserves authored contracts and native configuration. New projects start with the applicable `@1` packs for universal checks, TypeScript, Python and Rust.

To adopt the extra checks, choose `universal@2`, `typescript@2` or both in `[pack].use` in place of the corresponding `@1` selections. Each adds six rules. Their first check compares the working tree with the Git base and blocks new or worsened violations. Use `tenet check --all` to see inherited violations too.

The universal limits are 300 lines per production file and 50 per function. An approved workspace ratchet can preserve existing debt. A committed reduction lowers the allowance. New code keeps the strict limits. See [authority and adoption](.contracts/product/CONTRACT.md).

If a ceiling approval is out of date, `tenet status` and `tenet check` both exit 3. Run `tenet sync --dry-run` to compare the digests. Review the change with the owner before updating `.contracts/decisions.yaml`.

Provide the project’s native tools and generate any required inputs before checking. To include an ignored TypeScript route tree, add its literal path to the existing `[roles]` table in `tenet.toml`.

```toml
[roles]
generated = ["apps/web/src/routeTree.gen.ts"]
```

The compiler and resolver see this input. Ordinary lint and format checks omit it. Tenet records its contents or absence and leaves generation to you.

## Commands

```text
tenet
tenet status [path] [--json]
tenet check [--base <ref>] [--all] [--fresh] [--json | --github]
tenet ask <run[/finding] | contract[#clause]> [question] [--json]
tenet sync [--dry-run] [--json]
```

Authorize model access and spending outside the checkout. Missing permission or tools leave gaps wherever review still needs them. For automation, `--json` writes one document to stdout and progress to stderr. `--github` renders escaped annotations and a summary. Tenet never posts comments.

| Exit | Meaning, in precedence order |
| --- | --- |
| 130 | The caller cancelled. |
| 3 | Invalid arguments, configuration or operational failure. |
| 1 | A violation was confirmed, even with gaps. A blocked sync also returns 1. |
| 2 | Verification is incomplete with no confirmed violation. |
| 0 | The requested scope completed cleanly. |

## Build

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise run build
./workspaces/core/bin/tenet --version
```

Put `workspaces/core/bin/tenet` on your PATH to use the standalone binary.

Run `mise run check` to verify the standalone binary, repository policy and test suites offline. The review tests use scripted responses through Pi Durable. They make no paid model requests.

[Contracts](.contracts/index.md) ·
[License](LICENSE)
