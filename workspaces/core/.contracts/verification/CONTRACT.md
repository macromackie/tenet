---
id: core.verification
kind: boundary
owner: core
example: { path: src/graph/resolution/components.ts, export: componentsOf, shape: function }
governs:
  - "src/graph/**"
  - "src/contracts/**"
  - "src/sandbox/**"
  - "src/tools/**"
  - "src/check/**"
scopes:
  probe: ["src/{tools,check,contracts}/**"]
  native-reuse: ["src/{tools,sandbox,graph}/**", "src/check/**"]
  native-tools:
    - "src/{tools,sandbox}/**"
    - "src/contracts/**"
    - "src/check/**"
  bindings: ["src/{contracts,tools,sandbox}/**", "src/check/**"]
  isolation: ["src/{sandbox,tools}/**"]
  incomplete: ["src/{tools,sandbox,check,graph}/**"]
  measurements: ["src/{graph,contracts,tools}/**"]
  compiler-inputs: ["src/{graph,contracts,tools,sandbox}/**"]
---

# Shared read-only tools

## Start required probes alongside the coordinator. {#probe}

Implements [Supported outcomes](../../../../.contracts/evidence/CONTRACT.md#support).

Build one approved target list from adopted rules, bound checks and frozen inputs. Route eager work and every reviewer’s `probe` request through the same Effect service in `tools`. Start inevitable targets immediately. Let callers inspect, join or await a handle. Commit confirmed diagnostics as they arrive without waiting for a model turn. A green probe cannot settle unrelated behavior.

## Run identical targets once. {#native-reuse}

Implements [Evidence validity](../../../../.contracts/evidence/CONTRACT.md#validity).

Key execution by adapter version, executable, runtime, launcher, frozen installation, argv, cwd, configuration, environment, isolation limits, checker provenance and exact input manifest including absence. Exclude worker and claim IDs. Register a shared `Deferred` before launch. Cancelling one waiter must leave other consumers intact. A validated receipt hit skips staging, preflight and execution.

Test two workers joining an eager compiler run. Require one launch, correct coverage per consumer and one diagnostic per cause. Change a dependency or compiler setting and require a new invocation.

## Bind native diagnostics to covered subjects. {#native-tools}

Implements [Embedded standards](../../../../.contracts/distribution/CONTRACT.md#embedded-packs).

Use project-native `tsc --noEmit`, `oxlint`, `oxfmt`, `ruff`, `ty`, Cargo, Clippy and rustfmt as applicable, with checking options only. Validate toolchains, including launcher scripts, before use. Have the host issue receipts with target, version, inputs, covered subjects, exit, parsed diagnostics and output references. Distinguish a launch failure from a diagnostic exit.

## Execute only authorized check bindings. {#bindings}

Implements [Policy authority](../../../../.contracts/product/CONTRACT.md#authority).

Resolve the approved argv, directory, script and imported helpers from the policy side. Check the intended code side. Validate the claimed result and covered set against actual output. A script settles only its bound predicate. Reject an altered helper, forged receipt or unapproved command. A package script name grants no permission.

## Contain external execution. {#isolation}

Implements [Check-only execution](../../../../.contracts/product/CONTRACT.md#check-only).

Run external tools and plugins in `sandbox` against read-only frozen inputs. In-process selection of frozen data grants no authority to execute external tools. Allow bounded disposable writes. Deny arbitrary shell access, network, ambient credentials and checkout writes. Require isolation and explicit resource limits. Test attempted writes, timeout, launch failure and interruption. Terminate descendants and release temporary resources on every path.

## Keep incomplete coverage visible. {#incomplete}

Implements [Row outcomes](../../../../.contracts/evidence/CONTRACT.md#outcomes).

Name missing tools, unavailable isolation, timeouts, malformed output and incomplete coverage. Report explicit gaps for missing or partial retrieval. Leave unsupported claims inconclusive. Preserve confirmed failures even if output later truncates or the coordinator stops. Test a diagnostic followed by a timeout.

## Measure local syntax independently of graph resolution. {#measurements}

Implements [Production ceilings](../../../../.contracts/engineering/CONTRACT.md#ceilings).

Use Oxc for JS and TypeScript syntax, imports and the module DAG. Preserve Python and Rust analysis. Check strongly connected components of runtime edges separately from type, build and test edges. Enforce package boundaries on test imports. Check topology against its bound source. Require a valid nomination for example credit.

Measure every eligible production file and function even if an import fails to resolve. Apply 300 and 50 lines respectively. With authorized debt and a stable subject, use `max(nominal, min(seed, base))`. New or ambiguous subjects get strict limits. Missing required history leaves a gap. Test a 72-line seed reduced to 60 and reject 61.

## Keep generated compiler inputs out of ordinary lint scope. {#compiler-inputs}

Implements [Generated sources](../../../../.contracts/product/CONTRACT.md#generated-sources).

Make explicitly captured ignored sources available to resolution and TypeScript. Keep them out of `oxfmt` and `oxlint`. Exercise absence, appearance and changed bytes on reruns. Reopen affected consumers without invalidating unrelated contracts.
