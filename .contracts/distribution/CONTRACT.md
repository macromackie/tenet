---
id: distribution
kind: boundary
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/core/build.ts"
  - "workspaces/web/build.ts"
  - "workspaces/web/src/**"
  - "workspaces/web/content/**"
  - "mise-tasks/build"
  - "mise-tasks/release"
  - "mise-tasks/package-release"
  - "scripts/package-release.py"
  - ".github/workflows/release.yml"
---

# Distribution

## Ship one standalone executable per supported target. {#standalone}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Build with pinned Bun inputs. Record revision, dependency lock, build settings, target and artifact digest. Rebuild from a clean checkout and compare outputs. On every supported native target, copy only the candidate binary to a foreign directory without Bun, Node or installed JavaScript dependencies. Verify reproducible build identity, `--version`, `--help`, `status`, `sync`, embedded QuickJS worker, WASM and Pi telemetry (`TENET_RELEASE_PROBE=1`), startup latency and fail-fast exit 3 on missing `OPENROUTER_API_KEY` or zero or non-positive budget limits. Record Pi, worker and WASM identities with the build. Identify required project-native tools and live OpenRouter access separately. Exclude private inputs and run history from exports.

## Embed the shared standards. {#embedded-packs}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Ship `universal@1`, `typescript@1`, `python@1` and `rust@1` with their exact rule identities and implementation digests. Resolve the embedded catalog locally from the binary without remote fetches. Schedule only explicitly adopted rules. Test an unselected language alongside an adopted one.

## Keep adoption local and repeatable. {#adoption}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Preview conflicts, unsupported coverage, existing size debt and eligible authorities with `tenet sync --dry-run --json`. A blocking conflict returns 1 and leaves configuration intact. Compare a dry run and two successive syncs. For identical inputs only the first adoption may change `tenet.toml`. Preserve contracts, decisions and native configuration. Install no check trees, executables or helper libraries in the project.

## Preserve project authority across upgrades. {#pack-upgrades}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Keep TOML `version = 1` and existing `@1` selections. Recompute implementation and full-text policy digests. Surface changed bindings for owner review before carrying forward exceptions or debt. Verify a compatible project needs no rewrite. Isolate new history in `.tenet/v2/`. Leave other archives untouched and reject incompatible prior clearances.
