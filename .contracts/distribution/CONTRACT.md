---
id: distribution
kind: boundary
owner: tenet
governs:
  - "workspaces/core/src/**"
  - "workspaces/web/src/**"
  - "workspaces/web/content/**"
  - "mise-tasks/build"
  - "mise-tasks/release"
  - ".github/workflows/release.yml"
---

# Distribution

## Ship one standalone executable per supported target. {#standalone}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Build from pinned inputs with Bun. Record the source revision, dependency lock, build settings and artifact digest. Rebuild from a clean checkout and compare outputs. Exercise help, status and embedded checks on each target without Bun, Node, the checkout or installed JavaScript dependencies. Identify required project-native tools separately.

## Embed the shared packs. {#embedded-packs}

Implements [Lifecycle ownership](../engineering/CONTRACT.md#cohesion).

Ship `universal@1`, `typescript@1`, `python@1` and `rust@1` in the executable. Resolve exact versions and implementation digests. Verify that an offline installation can explain the resolved rules and run their embedded checks.

## Keep adoption local and repeatable. {#adoption}

Implements [Explicit effects](../engineering/CONTRACT.md#explicit-effects).

Preview pack conflicts before adoption. Compare the tree after a dry run and two successive syncs. Only the first actual adoption may change `tenet.toml` for identical inputs. Preserve authored contracts and native configuration. Never copy pack check trees, executables or helper libraries into the user’s repository.

## Preserve the project format across pack upgrades. {#pack-upgrades}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Keep TOML version 1 and the embedded `@1` pack identities for Tenet 1.2.0. Regenerate implementation digests at build time. Show migration conflicts, scope gaps and proposed size debt before adoption. A blocking sync conflict returns 1 and leaves the configuration unchanged.

## Upgrade a 1.2.0 project to 1.3.0 without rewriting its configuration. {#upgrade-1-3}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Check an unchanged version 1 project with the 1.3.0 binary. Resolve its existing `@1` pack IDs to the new implementation digests. A no-change sync preview must retain the debt count and any active authority digest without listing every oversized subject.

## Preserve 1.3 project settings and history on upgrade to 1.3.1. {#upgrade-1-3-1}

Implements [Public entry points](../engineering/CONTRACT.md#entry-points).

Run the 1.3.1 binary on an unchanged version 1 project. Keep its `@1` selections. Require an unchanged sync preview and replay a retained 1.3.0 run with its original verdict and report bytes.
