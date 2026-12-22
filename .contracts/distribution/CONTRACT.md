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
scopes:
  standalone:
    - "workspaces/core/build.ts"
    - "workspaces/core/src/{main.ts,cli/**,review/**,sandbox/**}"
    - "mise-tasks/**"
    - "scripts/**"
    - ".github/workflows/**"
  embedded-packs:
    - "workspaces/core/build.ts"
    - "workspaces/core/src/{tools,contracts}/**"
    - "workspaces/web/{content,src}/**"
  adoption:
    - "workspaces/core/src/{contracts,snapshot}/**"
    - "workspaces/core/src/cli/{sync,parse,definitions}.ts"
    - "workspaces/web/{content,src}/**"
  pack-upgrades:
    - "workspaces/core/src/{contracts,tools,storage,check}/**"
    - "workspaces/core/src/cli/sync.ts"
    - "workspaces/web/{content,src}/**"
---

# Distribution

## Ship one standalone executable per supported target. {#standalone}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Build with pinned Bun 1.5.0 and `compile.aot: true`. Trim locales to English and set `disallowCodeGenerationFromStrings: "strict"` and `aotAllowCodeFromDisk: false`. Disable bytecode and function source retention. Verify positive AOT emission statistics.

Build the same revision independently in two clean checkouts. Compare executables and compressed release archives byte for byte for each target. Reject embedded build-host paths. Record the revision, dependency lock, build settings, target, artifact digest and Pi, worker and WASM identities.

On each supported native target, copy only the candidate to an isolated directory without Bun, Node or installed JavaScript dependencies. Verify build identity, `--version`, `--help`, `status`, `sync`, the embedded QuickJS worker, WASM and Pi telemetry (`TENET_RELEASE_PROBE=1`). Require startup exit 3 on missing `OPENROUTER_API_KEY` or non-positive budget limits. Identify project-native tools and live OpenRouter access separately. Exclude private inputs and run history from exports.

Measure startup latency in CI. Current automated release qualification does not measure it.

## Embed the shared standards. {#embedded-packs}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Ship `universal@1`, `universal@2`, `universal@3`, `typescript@1`, `typescript@2`, `python@1` and `rust@1` with exact rule identities and implementation digests. Resolve the embedded catalog locally without remote fetches. Apply only selected packs and their inherited rules. Test an unselected language alongside an adopted one.

## Keep adoption local and repeatable. {#adoption}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Preview conflicts, unsupported coverage, existing size debt and eligible authorities with `tenet sync --dry-run --json`. A blocking conflict returns 1 and leaves configuration intact. Compare a dry run and two successive syncs. For identical inputs only the first adoption may change `tenet.toml`. Preserve contracts, decisions and native configuration. Install no check trees, executables or helper libraries in the project.

## Preserve project authority across upgrades. {#pack-upgrades}

Implements [Policy integrity](../engineering/CONTRACT.md#policy-integrity).

Keep TOML `version = 1` and existing pack selections. Recompute implementation and full-text policy digests. Surface changed bindings for owner review before carrying forward exceptions or debt. Verify a compatible project needs no rewrite. Isolate new history in `.tenet/v2/`. Leave other archives untouched and reject incompatible prior clearances.
