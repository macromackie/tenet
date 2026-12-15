---
id: core.verification
kind: boundary
owner: core
example: { path: src/mechanical/execute.ts, export: execute, shape: function }
governs:
  - "src/mechanical/**"
  - "src/packs/**"
  - "src/sandbox/**"
  - "src/evidence/**"
---

# Mechanical verification

## Resolve deterministic work first. {#mechanical}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Run `tenet check --all --mechanical --json` with provider configuration present. Assert zero provider calls, including classification. Discover nested contracts, execute or soundly reuse each selected check and identify excluded semantic work. In full mode, release proven diagnostics as soon as available while independent review continues.

## Delegate native checks by target. {#native-tools}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Group identical tool invocations by affected execution target. Delegate to oxlint, oxfmt and tsc, Ruff and ty, or Cargo, Clippy and rustfmt as applicable. Use check-only options. Bind structured diagnostics to subjects and include tool identity, inputs and configuration in reuse decisions. Test two obligations sharing one invocation.

## Preserve native results across cache hits. {#native-reuse}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Keep generated sources available to the compiler and exclude them from oxfmt. Compare the results with a warm check. A validated native cache hit must skip staging, probing and execution.

## Keep incomplete coverage visible. {#incomplete}

Implements [Complete accounting](../../../../.contracts/evidence/CONTRACT.md#coverage).

A missing tool, timeout, malformed result or partial predicate leaves the unsupported portion unverified. Preserve established violations. Test a mixed run and an unexpectedly empty inventory. Neither may report success.

## Contain checks and probes. {#isolation}

Implements [Check-only execution](../../../../.contracts/product/CONTRACT.md#check-only).

Run external commands in an isolated snapshot with explicit inputs, bounded resources and disposable writes. Deny execution when isolation is unavailable. Verify that attempted source writes leave the original tree intact and that timeout, failure and cancellation terminate descendants and release temporary resources.

## Validate the native execution environment. {#capabilities}

Implements [Embedded packs](../../../../.contracts/distribution/CONTRACT.md#embedded-packs).

Bind the selected runtime, launcher and frozen installation to each command. Share validated inputs within a snapshot. Refuse stale inputs and distinguish launch failures from tool diagnostics. Exercise a pinned Node wrapper, a direct Rust toolchain and a changed dependency.

## Keep syntax evidence independent of resolution. {#measurements}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Measure production ceilings from local syntax independently of unresolved imports. Keep test-only imports subject to package boundaries and outside production cycles. Check structured package topology against the bound manifest. Require a nominated example before awarding example credit.

## Check generated compiler inputs without expanding lint scope. {#compiler-inputs}

Implements [Generated sources](../../../../.contracts/product/CONTRACT.md#generated-sources).

Check an ignored, explicitly declared generated source with tsc on disk. Exclude auxiliary sources from both oxfmt and oxlint. Exercise absence, presence and a content change on a warm check.
