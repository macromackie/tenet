# Changelog

## v0.56.0

- Moved non-`bwrap` public CI, cross-compile, macOS smoke, and publish jobs onto prebaked Namespace runners (`namespace-profile-tenet-public-linux` 8x16 with `bun 1.4.5` and all four Bun cross-compile stubs preinstalled, plus `namespace-profile-public-macos` 6x14 Apple Silicon), while keeping Linux `bubblewrap` sandbox tests on full Linux VMs (`ubuntu-24.04` / `ubuntu-24.04-arm`).
- Eliminated the `Plan` workflow hop and Intel macOS runner queue by starting `check` and all four parallel target builds immediately on version commits, smoke-testing `x86_64-unknown-linux-gnu` inline, and smoke-testing both `aarch64-apple-darwin` (native) and `x86_64-apple-darwin` (under Rosetta 2 with explicit Mach-O architecture checks) in parallel on Apple Silicon.
- Added a direct SHA-256-verified Ubuntu 24.04 `bubblewrap` `.deb` fallback in `.github/scripts/install-sandbox.sh` when `bwrap` is not already preinstalled.

## v0.55.0

- Updated default models to `anthropic/claude-haiku-5.5` (keeper) and `openai/gpt-6.1-terra` (examiner), and fixed stdout pipe truncation on JSON reports larger than 64 KB by awaiting full stream drain before process exit.
- Parallelized the core engine across pieces, contracts, exams, surveys, and sandboxes (`PARALLEL_IMPROVE_PIECES = 6`, `DEFAULT_CONTRACT_CONCURRENCY = 8`, `MAX_JOB_SANDBOX_RUNS = 16`, `MAX_KEEPER_JOBS = 48`, `SCRIPTS_AT_ONCE = 8`, `MAX_SUITE_RUNS = 4`, `CASE_CONCURRENCY = 8`, `SURVEY_CONCURRENCY = 12`), overlapped blind Round-0 `sharpen` with `cases + validate`, and mounted a persistent `GOCACHE` inside warm sandbox containers to speed up Go script exams.
- Hardened the fix and repair loop: skipped redundant `dropFailingFixes` re-runs on single-fix targets, preserved full tail `drop_reasons`, added a broken-baseline suite guard so pre-existing red suites do not reject every fix, rejected ungoverned test-file edits during fixes, capped answer/maintain model turns (`ANSWER_MAX_REQUESTS = 8`, `MAINTAIN_MAX_REQUESTS = 10`), and sharpened Go/module-root check cwd guidance.
- Fixed macOS Seatbelt `PATH` toolchain resolution so host-installed language toolchains remain accessible inside sandboxed checks without leaking outside allowed paths.
- Unified public release CI into a single overlapping `Release` workflow using `oven-sh/setup-bun` (`no-cache: true`), parallel 4-target Bun cross-compilation on one `ubuntu-24.04` runner with fast `xz -T0 -1` archiving, inline Linux x64 smoke testing, and concurrent 3-target native smoke tests before tagging and publication.

## v0.54.0

- Added `docs/philosophy.md` and updated bundled docs and all five agent skills (`skills/tenet*`) around Tenet's four pillars: the 5-rung verification ladder (Rungs 1–3 scripts + blind-examined keepers today; Rungs 4–5 deterministic simulation and formal specs as escalation paths), canonical "one right way" convergence via committed `.contracts/`, agent-first explicit factoring, and low-entropy iteration with `lock -> refactor -> verify -> delete` refactoring locks.
- Fixed multi-bug `fix` verification deadlocks and soundness gaps: `acceptPatch` now unconditionally verifies the target contract even when a patch edits an ungoverned helper, tracks previously fixed clauses across sequential fixes so Bug B cannot regress an unreceipted Bug A, runs deterministic script/suite verification without waking LLM keepers on `fixed-suite` / `fixed-surface`, and fails closed when `fixed-surface` has no runnable script checks.
- Hardened `tenet improve` soundness and parallel-piece execution: unexamined or failed-exam clauses no longer emit cacheable `state: 'holds'` verdicts, `LoopState` preserves live keeper `StartQueue` and `CheckClaims` state across contract saves, `fixLane` flushes disk patches and invalidates cached baseline suite checks before releasing, per-piece exam budgets meter scoped `AsyncLocalStorage` spend, and `mixed` pieces stay governable when `fixed.reshape = "off"`.
- Tightened gate hashing, diagnostics, and surface extraction: scoped per-clause check file hashes (`checks/lib/` and boundary-aware sibling references including inline shell commands and extensionless imports), preserved `checks/lib/` across sharpen rounds, classified exit `127`/`126` and Go/Rust/TypeScript compiler failures in retry diagnostics, and replaced regex comment stripping in `fixed-surface` with language-aware comment/declaration extraction.
- Hardened `WarmPoolState` container close/release concurrency, prevented stripped-view fallback when warm slot acquisition returns empty, and forwarded Go/Rust/Python toolchain cache environment variables (`GOPATH`, `GOMODCACHE`, `GOCACHE`, `CARGO_HOME`, `RUSTUP_HOME`, `UV_CACHE_DIR`) in macOS Seatbelt and warm containers.
- Upgraded all three built-in packs (`554/554` clauses passing offline): moved low-signal/hazardous clauses to `held/` (`expect.assertions(n)`, single-`describe` wrapper, Rust `sorted-members` struct reordering, alphabetical object/dict key sorting), fixed Next.js `app/**/error.ts` re-exports, allowed `Option.match` and single-letter generic type parameters, narrowed Rust Clippy workspace lints to `all` + `pedantic`, documented verb/abbreviation lists inline in `typescript-naming`, and promoted nine offline script checks across TypeScript, Python, and Rust (including module mock-patching bans, unused/undeclared dependency checks, exports-map verification, and test-fixture isolation).

## v0.53.1

- Compiled standalone release binaries with Bun 1.4.5 bytecode caching (`--bytecode --format=esm`) and disabled runtime `.env` / `bunfig.toml` autoloading (`--no-compile-autoload-dotenv --no-compile-autoload-bunfig`), cutting cold CLI startup roughly 10× and preventing target repositories' `.env` or `bunfig.toml` files from affecting `tenet`.
- Fixed `node --test <file>` check commands when executed offline through the compiled binary (`BUN_BE_BUN=1`) by translating `--test` to `test`, so Node test-runner checks work with no external Node installation on `PATH`.
- Fixed `AbortSignal` listener leaks on job and engine cancellation, compiled complex contract glob patterns once instead of per path, and fixed missing spacing in internal panic messages.
- Updated bundled documentation and the `tenet` skill to cover `--time-limit`, `TENET_TRACE`, `summary.stages`, `TENET_SANDBOX=container`, and exit code `130`.

## v0.53.0

- Added built-in Effect `Tracer` stage telemetry across all 13 pipeline stages (`survey`, `draft`, `cases`, `validate`, `sharpen`, `exam_script`, `exam_reading`, `check`, `find`, `judge`, `fix`, `model`, `sandbox`), reporting per-stage call counts, durations, and errors in `tenet.report/1` (`summary.stages`) and optionally exporting Chrome Trace / Perfetto timelines via `TENET_TRACE=<path>`.
- Sped up warm-container sandbox runs by bind-mounting untouched top-level dependency folders (`node_modules`, `.venv`, `venv`) read-only (with an isolated writable `node_modules/.cache` reset between runs) and replacing synchronous per-run `rm -rf` cleanup with O(1) atomic rename into a sequentially reaped background trash folder — cutting `node_modules` sandbox latency up to 14× and lifting overall sandbox throughput 2×–5×.
- Restored full case-level concurrency in reading exams with immediate intra-case sibling repeat and inter-case cancellation on the first wrong answer, and capped exploratory agent `run` tool commands at 30 seconds so hung interactive prompts fail fast instead of stalling for 2 minutes.
- Added `--time-limit <seconds>` with a 78% soft wrap-up that stops starting new pieces, clause exams, and reading exams so active pieces finish `find -> judge -> fix`, plus a 95% hard stop that flushes the final report and funnel cleanly.
- Parallelized exam case inspection, suite validation, and contract exam passes (`CONCURRENCY = 4`) and capped initial `improve` clause exam batches at 5 weak clauses per piece (`stated` > `derived` > `observed`) so every piece reaches `find -> judge -> fix` quickly.

## v0.52.0

- Added a reusable warm container pool for `TENET_SANDBOX=container` copy-view runs, executing commands via `docker exec` with full sandbox hardening (`--network none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, non-root user, per-run project/`/tmp` cleanup, and read-only `TENET_FILES`) and immediate container destruction on timeout, limit hit, or job close — cutting container execution latency 3×–9× under parallel load.
- Parallelized `tenet improve` across up to two pieces concurrently (with a serialized patch lane so fixes never collide) and parallelized `lead` survey batches by sibling folder depth waves while keeping shallow-before-deep coverage semantics intact.
- Made both script exams and reading exams fail fast on round 1: false-alarm scripts stop after round 1 and skip bug cases when zero checks survive, and reading exams screen cases in order with a single repeat first before running parallel confirmation repeats — eliminating up to 7× wasted reading and sandbox runs while keeping full 3-repeat verification on every passing clause.
- Bounded check and sandbox concurrency with a 4-slot per-contract lane, a 2-slot heavy fixed-suite lane, an 8-slot job-wide sandbox cap, and 32 max concurrent keeper/examiner jobs.
- Added a once-per-job baseline check for `fixed.suite` rewrite validation so repositories with pre-existing red baseline suites do not burn time rejecting every rewrite case against a failing suite.
- Deprioritized test suites, fixtures, docs, examples, benchmarks, and `.d.ts` files in `rankPieces` so `tenet improve` targets production code ahead of test helpers.
- Fixed an unclosed `FileHandle` leak on sandbox `output.log` reads and writes under cancellation/abort.

## v0.51.0

- Replaced the Rust CLI and embedded Node worker IPC with one TypeScript codebase compiled into a standalone Bun 1.4.4 binary for `darwin-arm64`, `darwin-x64`, `linux-arm64`, and `linux-x64`. Tenet needs no external Node installation; `node` and `bun` check commands run through the compiled binary itself (`BUN_BE_BUN=1`) so offline checks do not fail on host version-manager shims.
- Sped up macOS sandbox view copies with parallel APFS `clonefile`, and mapped view paths consistently in macOS Seatbelt so shell checks embedding `{assets}` or `{scope}` and `TENET_FINDING` lines with absolute paths resolve against the project root.
- Fixed Linux `overlayfs` view cleanup when the kernel leaves `0o000` `work/work` directories behind by making the directory writable before removing it.
- Capped each piece's exam queue in `tenet improve` at half the remaining budget ($0.50 floor) while other pieces still wait, so one failing contract does not exhaust the run before other pieces get examined.
- Raised model-provider retry backoff to four retries over a 15-second window to absorb transient gateway and rate-limit failures.

## v0.50.1

- The first release with binaries since v0.37.0. The build of v0.50.0 stopped before it made any, because the worker's TypeScript config pointed at a file outside the public repository. The worker now has a config of its own.
- Rebuilt Tenet around contracts with keepers. A contract is a named folder `.contracts/<name>/CONTRACT.md` whose second-level headings are its clauses, each with a source line (`Stated by`, `Derived from`, `Observed.` or `Pack.`). Everything Tenet generates for a contract (checks, exam cases, `notes.md`, `questions.json` and `receipt.json`) lives in its `assets/` folder.
- Every contract has a keeper, a small model agent that checks, explains, answers and maintains it. A gate examines each keeper on planted bugs and equivalent rewrites before its verdict on a clause counts, and records whether a script or a reading settles the clause.
- The CLI is a home screen and seven verbs: `tenet`, `scan`, `check`, `fix`, `review`, `require`, `ask` and `improve`, with only the flags `--all`, `--json`, `--budget` and `--private`. Exit codes are 0 (every clause holds), 1 (violated), 2 (unverified or a question is open) and 3 (Tenet failed). The report goes to standard output, and the terminal, JSON (`tenet.report/1`) and pull request renderings come from one report value.
- Added the TypeScript, Python and Rust packs, embedded in the binary. `tenet scan` syncs each pack contract that governs a project file into the root `.contracts/`. Sync replaces the pack's files and never touches `notes.md` or `questions.json`, and an edited copy becomes the project's own.
- The packs live in `packs/`: `typescript` (29 contracts, 276 clauses), `python` (21, 152) and `rust` (20, 127). Each contract has `Pack.` clauses, the checks that settle them, tree exam cases and a receipt. They replace the 182 contracts of the separate contract library, which is retired.
- A pack ships only clauses that passed their exam. The 66 clauses whose keeper failed, or that had no receipt entry, wait in each pack's `held/` folder with their cases and the reason, and the binary does not carry them.
- Added five agent skills in `skills/`: `tenet`, `tenet-contract-curation`, `tenet-code-curation`, `tenet-architecture-curation` and `tenet-test-curation`. Copy a skill's folder into a repository's `.agents/skills/`.
- Added `tenet.toml` for packs, models, budget, fixed constraints (`suite`, `surface`, `reshape`) and exemptions, and a state directory `.tenet/` that holds the verdict cache, keeper conversations and resumable runs.
- Added a Node worker, embedded in the binary, that owns the sandbox, the gate and every agent. `TENET_REPLAY` replays recorded model turns with no network request.
- Removed `init`, `audit`, `status`, `show`, `record`, `log`, `export`, `validate`, `doctor`, `contracts`, `skills`, `--deep`, `--shallow`, `--offline`, `--skip-semantic`, `--replay` and `--from-audit`, with no aliases. Removed numbered contract folders, `## Rules` and `## Local adaptations` sections, `scripts/.lock.json`, `.tenet.lock`, library adoption and three-way merge, and `.tenet/events.jsonl` and `.tenet/offline-check.json`.

## v0.50.0

- Published without binaries. Its changes ship in v0.50.1.

## v0.37.0

- Renamed `tenet check --offline` to `tenet check --skip-semantic` (moved under the `Fallback` help heading and hidden from short help, with hidden `--offline` and `--replay` compatibility aliases) so skipping semantic contract review is explicit and unmistakable; updated terminal output and `tenet status` summaries to state clearly that semantic contract review was skipped while keeping `.tenet/offline-check.json` and JSON keys (`offline_checks`, `"mode": "offline-check"`) backwards-compatible.
- Aligned core product contract `025-cli-output-and-model-requirement` with `tenet check --skip-semantic` and its hidden `--offline` / `--replay` compatibility aliases.

## v0.36.0

- Made deep adversarial edge-case synthesis the default mode for `tenet scan` and `tenet audit` (and the embedded checker's `runAudit`), adding `--shallow` to opt into the lighter, faster pass while retaining `--deep` as a compatibility no-op (`--deep` and `--shallow` conflict; `tenet audit --replay` also rejects `--shallow`).
- Updated `tenet audit` terminal headers to display `shallow` instead of `standard` when `--shallow` is passed, and kept `tenet scan` offline-capable for catalog and `--starter` workflows unless `--ephemeral`, `--deep`, `--shallow`, or `--fresh` forces synthesis.
- Aligned core product contracts `024`, `025`, and `026` (and `.contracts/index.md`) with `scripts/` + slim `scripts/.lock.json` (`controlHash`), `tenet check --offline`, module-level consolidation, and default-deep `tenet scan`/`tenet audit`.

## v0.35.1

- Fixed `tenet fix --severity` severity resolution for consolidated module contracts (`commands/fix/contracts.rs`): enriches pinned checks from `.tenet/audit.json` by `(check, subject)` in addition to `(contract, check)` and deduplicates consolidated checks against legacy audit targets so `--severity high` / `--severity critical` reliably targets all matching checks inside consolidated module contracts.

## v0.35.0

- Consolidated multi-contract module synthesis into one clean module-level `.contracts/<NNN>-<module>/CONTRACT.md` per base module with merged runnable scripts in `scripts/` and a single slim `scripts/.lock.json`, preventing per-assertion `.contracts/` folder bloat while preserving single-contract names when a module has one rule.
- Slimmed persisted `scripts/.lock.json` pin files by replacing embedded full-file `good`/`defect`/`refactor` control copies with a compact SHA-256 `controlHash`, cutting committed pin size by ~90% while keeping full backwards-compatible reads of legacy pins.
- Tightened `tenet scan` / `tenet contracts recommend` catalog precision (`tenet-adoption`): excluded `site/`, `demo/`, `docs/`, `examples/`, `benchmarks/`, `fixtures/`, and test folders from frontend and code-surface detection, and required real database/ORM or UI/CSS/JSX signals for `data-*`, `ui-*`, and `web-*` contracts so pure libraries no longer receive false-positive SQL or design-token recommendations.
- Persisted `tenet check --offline` receipts in `.tenet/offline-check.json` so `tenet status` immediately displays offline check pass/fail summaries and `Next tenet fix` guidance before any model review; fixed duplicate `expected`/`observed` lines on offline failure rows and singular `1 file`/`1 script` grammar in coverage output.

## v0.34.1

- Restored `cargo-dist-version = "0.33.0"` in `Cargo.toml` so release packaging builds and publishes all four native `v0.34.x` binaries cleanly.

## v0.34.0

- Unified Tenet around `.contracts/<NNN>-<name>/{CONTRACT.md, scripts/ + scripts/.lock.json}` as the single portable source of truth: qualified runtime checks now materialize as standalone runnable `.mjs`/`.py`/`.go`/`.rs` scripts inside `scripts/` beside a compact `scripts/.lock.json` with SHA-256 hand-edit protection, while preserving backwards-compatible reads of catalog `assets/` and legacy `agent-checks.lock.json`.
- Added `tenet scan` (`--apply`/`--yes`, `--ephemeral`, `--base`, `--deep`, `--starter`, `--library`, `--scope`, `--repros-dir`, `--fresh`, `--max-requests`, `--json`): discovers missing catalog contracts and synthesizes/falsifies module behavioral contracts in one flow, materializing into `.contracts/` (`--apply`) or `.tenet/scan/.contracts/` (`--ephemeral`), while keeping `tenet init` and `tenet audit` as compatible aliases.
- Added `tenet check --offline` (alias `--replay`) to replay static checks, local project checks, and locked runtime scripts across `.contracts/` and `.tenet/scan/.contracts/` with zero model calls and no provider API key.
- Unified `tenet fix` to repair both native linter violations and failing runtime checks from `.contracts/`, `.tenet/scan/.contracts/`, or `.tenet/audit.json` without requiring `--from-audit`, and added `--severity <critical|high|medium>` backed by structured `severity` on findings.
- Upgraded `tenet status` with a repo-wide offline contract coverage map (`governed` vs. `uncovered` source files and folders, plus additive `coverage` in `--json`), and displayed runnable script paths in `tenet show`.

## v0.33.0

- Fast-failed `unresolved` witness pre-checks in `tenet fix --from-audit` (`audit/fix/fix-group.mts`): witnesses whose sandbox pre-check is `unresolved` (missing host toolchain or external dependency) are reported immediately as `unresolved` with zero LLM repair requests spent instead of entering the retry loop, while live `failed` witnesses in mixed groups still proceed to repair.
- Added shim-proof host Go toolchain resolution (`sandbox/runtimes/read-go-tool.mts`): validates candidate `go` binaries via `realpath()` so version-manager shims (`mise`, `asdf`, `rtx`) are skipped in favor of real `go` installations on `GOROOT`, `PATH`, `/usr/local/go/bin`, `/opt/homebrew/bin`, or `mise/installs/go/latest/bin`.
- Extended in-root Python dependency discovery (`sandbox/project-deps.mts`) to check `venv/` alongside `.venv/` while preserving strict canonical in-root confinement.

## v0.32.0

- Added Rust in-crate (`#[cfg(test)]`) probe execution (`sandbox/runtimes/is-rust-in-crate-probe.mts`, `write-rust-lib.mts`, `build-rust-command.mts`, `RUNNER_REVISION = 9`): probes declaring `#[test] fn tenet_observe()` compile against an ephemeral `src/__tenet_lib.rs` wrapper via `rustc --test` inside macOS Seatbelt and Linux `bubblewrap` (never mutating `src/lib.rs`), unlocking direct testing of `pub(crate)` and private internal Rust modules with full `build.rs` cfg and `OUT_DIR` support.
- Forwarded `module.relatedFiles` (public package/crate entrypoints and cross-module seams) into candidate verification reference samples (`audit/run-round.mts`), and upgraded sample discovery (`discovery/discovery.mts`) to bounded UTF-8 prefix truncation (`MAX_SAMPLE = 12 KiB`, `MAX_SAMPLES = 48 KiB`) so larger public facade files such as `src/lib.rs` and `lib/svgo.js` reach probe generation intact instead of being silently dropped.

## v0.31.0

- Upgraded sandboxed TypeScript execution (`node-resolve-hook.mts`, `RUNNER_REVISION = 8`) with a `load` hook that strips types via `module.stripTypeScriptTypes` and automatically elides bundler-style value imports and re-exports of type-only symbols (`export interface` / `export type`, including `export * from` chains), unlocking non-`verbatimModuleSyntax` TypeScript repositories without external compiler binaries.
- Added prebuilt Rust `build.rs` artifact reuse (`sandbox/rust-build.mts`) without executing untrusted build scripts: parses safe `cargo:rustc-cfg` / `cargo::rustc-cfg` directives from canonical in-root `target/debug/build/<pkg>-*/output` and mounts `out/` read-only as `OUT_DIR` inside macOS Seatbelt and Linux `bubblewrap`, unlocking `build.rs` crates such as `serde_json`.
- Added Go `package main` same-package probe execution (`sandbox/resolve-probe-file.mts`, `build-go-command.mts`): probes defining `func TestTenetObserve` are staged as `tenet_observe_test.go` inside the subject's package and executed via `go test -run ^TestTenetObserve$ -v`, unlocking `cmd/*` CLI packages alongside library packages.
- Attached nearest public package/crate entrypoints (`src/lib.rs`, `package.json` `main`/`module`/`name` facades, `src/index.*`, `<pkg>/__init__.py`, root `<mod>.go`) to leaf and plugin shards in `tenet audit` discovery (`discover/seams/entrypoints.rs`), raising `related_files` capacity to 5 so probes always see the public API entrypoint.
- Upgraded `tenet fix --from-audit` to be test-aware and salvage best zero-regression partial fixes: wires bounded repository `testFiles` into `AuditFixGroup` and `fix-prompt.md` so repairs preserve existing test expectations, and retains the highest-yield zero-regression partial patch when a multi-witness group cannot fix every witness within the retry budget.

## v0.30.1

- Fixed relative `--root` resolution (including default `.`) across `tenet audit`, `tenet audit --replay`, `tenet fix --from-audit`, and `tenet check` worker dispatch (`crates/tenet-checks`): canonicalized `root` to an absolute path before passing it to the embedded checker worker running in its isolated temporary directory, preventing default-root invocations from reading the worker directory instead of the user's checkout.
- Accepted the host-injected `progressFile` field in strict `AuditReplayRequest` and `AuditFixRequest` wire schemas (`replay-wire.mts`, `fix-wire.mts`) so Rust host calls to `tenet audit --replay` and `tenet fix --from-audit` decode cleanly in the embedded worker.

## v0.30.0

- Added zero-LLM witness regression replay (`tenet audit --replay [--json]`): re-executes every persisted failing witness reproducer from `.tenet/audit.json` against the current working tree inside the isolated OS sandbox (`mode: "audit-replay"`) with zero LLM requests and no provider API key required, reporting each witness as `FIXED (PASS)`, `STILL FAILING`, or `ERROR` and exiting `0` when all witnesses pass or `1` when any still fail or error.
- Added closed-loop verified witness repair (`tenet fix --from-audit [--max-requests N] [--severity critical|high|medium] [--dry-run] [--json]`): groups persisted failing witnesses from `.tenet/audit.json` by module and severity, proposes targeted unified edits, verifies inside the isolated sandbox that failing witnesses flip `FAIL -> PASS` while all persisted module guards remain `PASS` (zero regressions), and atomically writes verified edits (or reports a preview in `--dry-run`) while preserving `.tenet/audit.json` so `tenet audit --replay` confirms every fix.
- Extended the sandboxed Node.js ESM loader hook (`node-resolve-hook.mts`, `RUNNER_REVISION = 7`) to resolve extensionless TypeScript relative and package self-name imports (`.ts`, `.mts`, `.cts`, `.tsx`, plus `/index.*` and `.js -> .ts` / `.mjs -> .mts` / `.cjs -> .cts` fallbacks) strictly within the staged working directory, unlocking Node 22+/24+ type-stripping TypeScript repositories.

## v0.29.0

- Isolated probe JSON observation from noisy library stdout (`parseProbeStdout` + `RUNNER_REVISION = 6`): supports pure JSON, explicit `__TENET_JSON__:` sentinels, trailing single-line JSON after framework logs (such as `[GIN-debug]`), and trailing multi-line JSON blocks so stdout-logging frameworks no longer drop valid probes as `unresolved`.
- Upgraded control patch matching (`applyControl`) with bidirectional LF/CRLF normalization, optional `line` / `occurrence` disambiguators, trimmed-line contiguous block matching with re-indentation, line-numbered ambiguous match diagnostics, and large-file edit ceilings.
- Added external missing-dependency fast-fail across Python, Node, Go, and Rust (`missing-package.mts`): slices Python/Node tracebacks from the tail so chained `ModuleNotFoundError`/`ImportError` exceptions are preserved, distinguishes missing host packages from fixable local import typos, and partitions unrecoverable errors out of repair loops with zero wasted retries.
- Unlocked safe brownfield qualification in `tenet audit`: allows single-fix brownfield controls (`defect === actual && good !== defect`) without a redundant `refactor` mutant, and promotes clean unmodified failing witnesses with `repro` through a mandatory Skeptic v2 confirmation gate (auto-downgrading to `unresolved` if Skeptic rejects, omits, or cannot run, and never polluting `.contracts/` pins).
- Filtered hidden tool/cache dot-directories (`.yarn/`, `.venv/`, `.cache/`, `.tox/`, `.next/`, `.pytest_cache/`, etc.) across `tenet-engine`, `tenet audit`, and the embedded checker discovery while preserving `.contracts/`, `.github/`, and root dotfiles.
- Upgraded `checker-prompt.md` and `audit-prompt.md` to synthesize deterministic 50–300 case `< 200ms` combinatorial/property fuzzing probes with ~30-step minimal counterexample shrinking (`{"ok":false,"passed":<n>,"case":...}`).

## v0.28.0

- Fixed silent dropping of oversized docs, tests, cross-module seam files, and monolithic production files in `tenet audit`: `readModulePacket` now reads bounded UTF-8 prefixes on line boundaries instead of discarding files above per-file byte limits, and `discover` automatically splits monolithic source files (`> 48 KB` up to `512 KB`) into contiguous semantic definition-aligned line windows (`windows`) so every part of large core files is audited with header/import context intact.
- Reserved Skeptic v2 request budget (`SKEPTIC_RESERVE_REQUESTS = 1`) during module verification and avoided starting under-budgeted trailing modules so surviving live witnesses always pass through test-aware Skeptic v2 triage and receive calibrated severity rankings (`[critical]`, `[high]`, `[medium]`).
- Improved core-first module discovery in `tenet audit`: skipped vendored and codegen directories (`_vendored`, `_vendor`, `vendored`, `third-party`, `codegen`) from the audit queue while keeping them in `runtime_paths` for sandbox imports, pushed pure data/constant tables behind executable logic modules, and added inbound import fan-in centrality tie-breaking.
- Added `--repros-dir DIR` to `tenet audit` to materialize runnable witness reproducer scripts (`.py`, `.mjs`, `.go`, `.rs`) on demand and attach `repro_path` to JSON and terminal output while keeping default runs worktree-clean.

## v0.27.0

- Attached minimal executable witness reproducers (`repro`: `runtime`, `expected`, `observed`, and bounded probe `code`) directly onto every live failing behavior finding in `tenet audit` and `tenet check`, surfaced in JSON and terminal output and fed into Skeptic v2 so both witness triage and downstream fixing agents inspect the exact failing probe without reinventing it.
- Added static cross-module seam discovery (`relatedFiles` / `relatedSources`) in `tenet audit`: each shard scans bounded imports and same-package Go siblings across the repository's runtime closure and attaches up to 4 external caller/callee files as read-only seam context for contract synthesis and skepticism.
- Upgraded closed-loop Round 2 sharpening in `tenet audit --deep`: Round 2 now fires for multi-file shards with at most one covered witness subject or unresolved Round 1 checks, feeding `priorGuards`, `priorWitnesses`, and `priorUnresolved` diagnostics back so Round 2 targets uncovered files and adapts around harness friction.
- Added just-in-time diff hardening (`tenet audit --base REF`): scopes module discovery to modules containing tracked or untracked changes since `REF` (while preserving the full runtime closure for sandbox imports), passes `changedFiles` to prioritize changed surfaces, and leaves `.tenet/audit.json` untouched.

## v0.26.0

- Upgraded `tenet audit` witness skepticism to a severity-ranked, test-aware triage pass: module discovery attaches up to 4 relevance-matched existing test files (`testFiles`) per shard, the skeptic inspects bounded test snippets alongside module source and docs to reject witnesses that contradict pre-existing tests or documented quirks, and surviving live witnesses are tagged (`[critical]`, `[high]`, `[medium]`) and sorted highest-severity first.
- Mounted the host Go module cache (`GOMODCACHE`) read-only inside macOS Seatbelt and Linux `bubblewrap` sandboxes alongside staged `go.sum` files (while keeping `GOPROXY=off`, `GOSUMDB=off`, and `CGO_ENABLED=0`), unlocking isolated Go behavior checks and `tenet audit` on external-dependency Go modules without requiring `go mod vendor`.

## v0.25.0

- Upgraded `tenet audit --deep` to a two-tier synthesis and verification architecture: contract synthesis, closed-loop hypothesis sharpening, and witness skepticism default to a stronger reasoning model (`openai/gpt-6.1-terra` at `medium` reasoning effort, overridable via `TENET_AUDIT_MODEL`), while sandboxed probe qualification and repair remain on the fast, low-cost generation model (`TENET_AGENT_MODEL`, defaulting to `openai/gpt-6-luna`).
- Added a bounded closed-loop execution-feedback sharpening round in `tenet audit --deep`: when a module qualifies passing guards with zero failing witnesses and budget remains, Tenet feeds the already-verified guards back to synthesize 1 to 3 deeper adversarial contracts targeting unexplored seams, round-trips, metamorphic relations, and edge cases.
- Added a batched skeptic reflection pass over live failing audit witnesses: each failing witness is checked against the module's source and documentation, keeping confirmed defects as failing witnesses while downgrading clear false positives to `unresolved` with the skeptic's explanation.
- Added universal property-based, metamorphic, and differential oracle guidance to the audit and behavior-check prompts, enabling deterministic bounded property loops (10 to 60 structured edge inputs in pure stdlib) and cross-path/reference consistency checks inside the isolated sandbox.
- Added static test-gap prioritization and relevance-ranked documentation matching in `tenet audit` discovery: production files with the fewest mentions across the repository's test suite are flagged in `lowTestFiles` and prioritized first, and each module receives its highest-overlap `docs/*.md` or `docs/*.rst` files alongside the root README.

## v0.24.1

- Kept generated and locale source directories (`gen/`, `generated/`, `i18n/`, `l10n/`, `locale/`, `locales/`, `translations/`) in the `tenet audit` sandbox runtime closure (up to 1,024 files) while continuing to exclude them from audited module shards, so crates like `syn` that compile generated modules alongside hand-written code build cleanly in the sandbox without spending audit budget on generated or translation files.
- Coalesced tiny sibling leaf directories (4 or more sibling directories with at most 2 source files each, such as per-plugin subdirectories) under their shared parent before sharding in `tenet audit`.
- Extended the sandboxed Node.js `module.registerHooks` ESM loader hook to resolve package self-name imports (such as `import pkg from "pkg"` and `import sub from "pkg/subpath"`) strictly inside the staged working directory, preferring live staged source entrypoints (`src/index.*`) over unbuilt or stale `package.json` `main`/`module` dist targets.

## v0.24.0

- Added `tenet audit [PATHS...] [--deep] [--save] [--fresh] [--max-requests N] [--json]`: discovers production source modules (skipping tests, fixtures, vendor, and build directories), synthesizes per-module behavioral contracts (with optional `--deep` adversarial edge-case synthesis), falsifies them immediately inside the isolated OS sandbox, persists resumable progress in `.tenet/audit.json` without touching the working tree, and optionally persists verified contracts plus pre-qualified `agent-checks.lock.json` pins into `.contracts/` with `--save`.
- Added a bounded Node.js `module.registerHooks` ESM loader hook (`--import data:text/javascript,...`) inside macOS Seatbelt and Linux `bubblewrap` sandboxes to resolve extensionless relative ESM imports (`./constant` -> `./constant.js` and `./dir` -> `./dir/index.js`) strictly within the staged working directory, unlocking Babel-style ESM repositories.
- Automatically enabled satisfiable local optional Cargo features (such as `full`, `visit`, `fold`, and `extra-traits`) alongside default features when compiling multi-file Rust crates inside the sandbox, while skipping test/bench/unstable/no-std features and features whose external crates are absent from `target/debug/deps`.
- Lifted core behavior-check ceilings: raised the `fx` generation context window to 256k tokens, raised prompt discovery budgets to 512 KiB / 240 files while excluding test and fixture files from prompt packets when production code exists (retaining them in execution closure), raised the per-bundle check limit to 16, added partial-bundle repair plus up to two full repair turns without losing already-qualified checks, and suppressed redundant `? REVIEW .../coverage` warnings once concrete executable behavior checks qualify.
- Raised default `--max-requests` in `tenet check` from 1000 to 2000 and reserved a bounded slice of each OpenRouter run's request budget (`min(3 * contracts, budget / 5)`) so large semantic file sweeps cannot starve behavior-check generation.

## v0.23.1

- Raised the Linux `bubblewrap` `/tmp` tmpfs bound to 256 MiB and CPU limit to 30s for compiled behavior-check runtimes (`go` and `rust`) so cold Go stdlib compilation inside `GOCACHE=/tmp/gocache` succeeds cleanly while keeping 64 MiB for interpreted runtimes (`node` and `python`).

## v0.23.0

- Added multi-file Rust crate support (`src/lib.rs`) to isolated behavior checks: Tenet reads `Cargo.toml` (falling back to the repository root for subdirectory-scoped contracts), extracts the crate name, edition, and transitive default features, compiles `src/lib.rs` with prebuilt read-only `target/debug/deps` inside macOS Seatbelt or Linux `bubblewrap`, and links the probe against the compiled crate without running `cargo` or `build.rs`.
- Added the Go behavior-check runtime (`runtime: "go"`): discovers `.go`, `go.mod`, `go.sum`, and `*_test.go` files, runs offline `go build` + exec inside macOS Seatbelt and Linux `bubblewrap` (`CGO_ENABLED=0`, `GOPROXY=off`, `GOSUMDB=off`, read-only in-root `vendor/`), falls back to root `go.mod` when contracts are scoped under a subdirectory, fingerprints the Go toolchain in replay receipts, and reports Go availability in `tenet doctor` and `tenet contracts recommend`.
- Fixed embedded worker launching (`crates/tenet-checks`) to resolve the real `node` binary directly instead of version-manager shims (such as `mise/shims/node`) that clobber `PATH` when `env_clear()` runs, and forwarded `GOROOT` and `GOPATH` alongside `RUSTUP_HOME` and `CARGO_HOME`.
- Added nested macOS Seatbelt diagnostics (`sandbox-exec: Operation not permitted`) in both behavior-check preflight and `tenet doctor`, explicit context-window overflow diagnostics in `fx-json`, and a 300 KiB prompt budget cap so large test suites do not overflow the checker generation window.
- Reorganized `checker/sandbox/` into `runtimes/`, `os/`, and `controls/` subpackages with shared Node/Python command builders, split Cargo manifest parsing into `parse-cargo-manifest.mts`, split `tenet-adoption` surface tables into `catalog/surface/terms.rs`, and added `checker/README.md`.

## v0.22.0

- Removed `--local` from `tenet check` and `tenet status` so `tenet check` always requires model credentials (`OPENROUTER_API_KEY` or a configured provider) and never poses as an offline substitute for semantic review. Declared project checks (`checks/NAME.json`) continue to run inside `tenet check --final` alongside semantic review.
- Fixed `tenet status` on large and `decisions`-filtered repositories so valid `.tenet/agent-checks/` behavior receipts are preserved across `status` lookups, and surfaced verified behavioral failures directly on contract summary rows (`× <contract> fail · behavior failed · model X%`, suppressing contradictory `leans no violation` notes, plus `"behavior_failed": true` in `--json`).
- Mounted canonicalized in-root project dependencies (`node_modules`, `.venv` `site-packages`, and prebuilt Rust artifacts in `target/debug/deps`) read-only inside macOS Seatbelt and Linux `bubblewrap` behavior-check sandboxes without running package installs or Cargo build scripts, while blocking out-of-root symlinks, dependency writes, and sibling host reads.
- Improved behavior-check error diagnostics to extract real Node, Python, and Rust errors (`ERR_MODULE_NOT_FOUND`, `ModuleNotFoundError`, `E0432`/`E0463` with `cargo build` hints) instead of runtime version banners, and skipped futile repair turns when an external dependency is missing.
- Ranked behavior-check file discovery by overlap with contract names and backticked identifiers or filenames while down-ranking generated (`gen/`, `generated/`), compatibility (`_future/`, `compat/`), and vendor paths.
- Normalized oversized (`>400` character) and structured-object `open` planner items instead of discarding valid candidate bundles, and added targeted single-control repair guidance when only `refactor` fails or collides with `good`.
- Added formatter, AST, and tokenizer surface signals in `tenet contracts recommend` for the new `code-idempotent-transformations` catalog contract.

## v0.21.0

- Raised host-tool discovery and sandbox preflight timeouts in the embedded checker worker (`rustc` and `python3` discovery from 5s to 20s; sandbox preflight from 5s to 15s) to eliminate cold-runner timeout flakes on Linux and macOS CI runners.
- Separated `fx` failure-explanation requests and cost from probe generation in `behavior_checks` telemetry (`generation.explanation_requests` and `generation.explanation_cost_usd` alongside `generation.requests` and `generation.returned_cost_usd`), added `pin_reused` on behavior findings when a matching `agent-checks.lock.json` pin is replayed without generating new probes, and surfaced `· cached` and `· replayed pin` tags plus a `Behavior checks` section heading in `status`, `show`, and `--final` output.
- Added `--json` output (version 1) and Ruff/Vitest-styled human diagnostics to `tenet record`, ensured `doctor --json`, `init --json`, and `record --json` emit structured JSON error records on failure, added `Behavior pins` inspection and missing `.tenet/.gitignore` warnings to `tenet doctor`, and added missing credential onboarding hints to `tenet init`.
- Expanded `tenet contracts recommend` to recognize GitHub Actions workflows (`.github/workflows/*.yml`), Terraform definitions (`*.tf`), CLI stdout/stderr channels, React hooks, Effect schemas/errors, Rust tracing spans, and SQL queries, while fixing singularization of `postgres` and tightening `data-sql-*`/`data-postgres-*` gating so non-database schemas never trigger SQL recommendations.

## v0.20.0

- `tenet check` now always requires a model and removes the `--no-model` flag so no check silently skips model review. Offline inspection commands (`init --starter`, `doctor`, `status`, `show`, `log`, `export`, `validate`, `contracts`, `skills`, and `check --dry-run`) continue to work without credentials, and `--max-requests 0` still bounds new model requests to cached answers.
- Added `tenet init` for Day-1 onboarding (catalog recommendations with optional `--yes` install, or `--starter [NAME]` to scaffold a valid local `CONTRACT.md` without overwriting existing files) and `tenet doctor` to verify credentials, Node.js/npm, macOS Seatbelt or Linux `bubblewrap`/`prlimit` sandbox availability, language runtimes, `.contracts/`, `.tenet.lock`, and untracked `.tenet/` state.
- Upgraded terminal diagnostics to a Ruff/`ty` + Vitest hybrid layout: vertically separated `× FAIL` and `? REVIEW` diagnostic blocks with clickable `╭─[path]` pointers, terminal-width-aligned `│` gutter wrapping, `= help:` footers, styled `annotate-snippets` parse errors, clean `Contracts`/`Checks`/`Duration`/`Review`/`Next` summary rows with explicit exit-code explanations, clean `Local checks` status badges (replacing raw debug enum output), live streaming behavior-check phases (`discovering source`, `generating checks`, `qualifying controls`, `repairing checks`, `replaying checks`, `explaining findings`), and cleaned `--help` groups across all subcommands.
- Split the Rust workspace into five acyclic crates (`tenet-contracts`, `tenet-engine`, `tenet-adoption`, `tenet-checks`, and `tenet`) and organized the embedded checker worker into focused `fx/`, `review/pin/`, and `review/receipt/` modules.
- Failed and unresolved behavior-check findings now pass through a bounded `fx` explanation turn (when credentials and request budget allow) to produce concise, situation-specific plain-English diagnostics grounded in the contract and observed output without altering recorded outcomes.
- Behavior checks now run on macOS using `/usr/bin/sandbox-exec` in addition to Linux using `bubblewrap` and `prlimit`. Tenet checks sandbox availability before spending an OpenRouter request, canonicalizes symlinked parent paths such as `/var` and `/tmp` on macOS, and forwards bounded worker stderr when the embedded Node runtime exits non-zero.
- Linux sandboxes raise `prlimit` process and address-space limits (`--nproc=512`, `--as=4 GiB`) and cap runtime thread pools so probes do not hit per-UID process limits in container and CI environments.
- Behavior-check discovery raises single-file and prompt source bounds to 128 KiB and 384 KiB, ranks manifests and public modules ahead of private `_`-prefixed internals and tests, sets `PYTHONPATH` for `src/`-layout Python packages, and surfaces sanitized stderr diagnostics when an isolated probe fails.
- Checker generation accepts compact find/replace edit controls alongside full-file controls and materializes them into concrete sources before writing `agent-checks.lock.json`. Tenet qualifies generated candidates only on their controls, retries once with qualification errors when no candidate qualifies and request budget remains, and saves qualified checks even when another candidate in the same bundle fails qualification.
- `tenet contracts recommend` checks repository structure before suggesting domain-prefixed catalog contracts, filters generic terms such as `file`, distinguishes in-place edits on borrowed inputs from service mutations, and scans up to 64 KiB per sampled file.
- Updated public documentation and agent skills with opinionated workflows for fresh-codebase adoption vs. PR reviewer bots, two-layer behavior-check caching (`agent-checks.lock.json` and `.tenet/agent-checks/`), and mixing automated checks with manual review clauses in one contract.

## v0.19.0

- Run `tenet contracts recommend` to see catalog contracts that fit the current repository and the source evidence for each suggestion.
- Tenet can generate behavior checks for plain-English contracts on supported Linux projects. A generated check must accept two working examples and distinguish a defective one before Tenet reports what it observed in the project.
- Pull request checks in GitHub Actions can discover the merge base from the event. Local reviews and explicit bases keep their existing behavior.
- Use `tenet fix` to apply supported native fixes for an adopted contract and check the resulting edit.

## v0.18.0

- Qualify a local checker on known-good, deliberately broken, and behavior-preserving examples with `tenet check --qualify CONTRACT/CHECK`.
- After the last edit, use `tenet check --final` to check the current source and see which semantic and executable claims still need attention.

## v0.17.0

- Run trusted project tests and linters with `tenet check --local`. Replay individual failures, inspect dependency changes, and opt reproducible checkers into reuse. `status` can also compare independent checker receipts using `--evidence`.

## v0.16.2

- Oversized selected or supporting source leaves affected checks incomplete and pending for review, while unrelated
  admissible checks continue. The captured-source retention bound remains in place.
- Reviews track exact source content even when large-file text cannot be retained. Same-size edits invalidate earlier
  conclusions, and unreadable source cannot keep a favorable conclusion current.
- A full named check without explicit paths includes unchecked adopted contracts in `status` and `show --pending` as
  `not_checked`. Explicit path selections retain their existing scope.

## v0.16.1

- Release automation runs version parsing with pinned Python 3.14.7 on native GitHub runners.

- Checks default to Jev 1.14 for both providers. `--model` and `TENET_MODEL` can still select the supported Jev 1.13
  revision explicitly. Existing answers from a different model are reassessed.
- `check --contract-batch-size N` can assess several contracts for one file in a shared request. The default remains
  1. Reports retain each pair's result and shared request identity, and provider usage counts once per dispatch.
- Check JSON events use version 5. Dry-run output separates file/contract pairs, cached answers, and planned provider
  dispatches. Consumers must not count one shared request's usage again for each pair it answers.
- `check` and `export` accept `--context-profile long` for evidence up to 1 MiB. The default remains `standard`,
  with its 64 KiB evidence limit. Larger byte bounds do not guarantee provider token admission or review quality.
- Oversized supporting context leaves affected assessments incomplete or unresolved for manual review. Other
  admissible checks continue, and exports can retain the complete context within their packet bound.
- Unchanged file/contract answers remain reusable as contracts are added or unrelated files change. Grouped questions
  use a separate cache protocol, and changing the context profile requires new answers. Combined assessments still
  refresh when the evidence in their scope changes.

- Oversized individual diffs automatically receive advisory checks of complete hunk groups within the existing input,
  concurrency, and request limits. Saved results identify examined ranges and oversized or unsent groups. The file
  stays incomplete for whole-file review, and completed answers are cached for reruns.
- Saved reviews retain the combined assessment's outcome, input size, limit, and evidence identity alongside file
  findings. `show` lists flagged files first and supplies a quoted follow-up command.
- Dry-run JSON includes hunk plans and request counts per contract. Each completed group emits a `hunk_result` event.
- Saved file results retain failure reasons and retryability. Follow-up commands preserve the confidence threshold,
  and `show` prioritizes files with advisory hunk findings after complete-file findings.
- Hunk events include cache status and provider request receipts for cost and usage accounting without duplicating
  requests on their parent file results.

## v0.15.0

- OpenRouter payment and allowance failures now identify insufficient credits, a spent key, a configured spending limit,
  and temporary budget contention. Authentication failures remain separate. The JSON failure kind names each cause,
  and checks retain incomplete work for a later rerun. No command is automatically repeated after a permanent refusal.
- Update rustix to 1.1.6 for RUSTSEC-2026-0486.
- Library callers must handle the new `FailureKind` variants when matching exhaustively.

## v0.14.0

- `contracts outdated` reports an installed `CONTRACT.md` as `adapted` when it differs from its release only in a final
  `## Local adaptations` section. It reports `edited` only when the text above that section changed. The JSON `state`
  gains the `adapted` value. The lock format and its hashes are unchanged.
- `validate --strict-adaptations` exits 1 and prints `edited PATH` for each installed contract whose text above its
  local adaptations differs from its release. Plain `validate` is unchanged.
- `contracts update` writes the new release text of an adapted contract and appends its local adaptations unchanged, so
  an upstream change to the last line no longer conflicts. It reports the copy as `merged`. Edited copies still merge
  three ways.
- The guidance documentation no longer claims that `tenet check` never reads `.tenet.lock`; it reads the lock's
  `projects` list.
- Update pulldown-cmark to 0.13.6 to resolve RUSTSEC-2026-0433 without an ignore. Tenet parses Markdown without
  wikilinks, so the advisory's slow parse never applied to it.

## v0.13.0

- Library check, prediction, and evidence errors retain their typed causes. `CheckError<RequestError>` carries
  the provider's typed request error instead of erasing it into `anyhow::Error`. Callers match error variants directly.
  The `CombinedError` type is removed; use `tenet_engine::InputError`. These source API changes require caller updates;
  command-line exit statuses and valid-input JSON formats are preserved.
- YAML frontmatter uses safe Rust `serde-saphyr` instead of unmaintained `unsafe-libyaml`. Valid contract and skill
  metadata is preserved; malformed YAML diagnostic wording may differ. `tenet_contracts::DocumentProblem::Yaml` now
  carries `Box<serde_saphyr::Error>`.
- Update TLS, Tokio, Markdown, and Unicode dependencies to resolve the current RustSec advisories without ignores.
- Rust source and test modules now pass all configured Clippy groups, module-boundary checks, and source-copy checks.
  Shared test setup has one owner, and source files stay within the declared layout limits.

## v0.12.1

- The release smoke provider binds directly to loopback without resolving a hostname, waits until its port is ready,
  and reports a provider process that exits during startup. The previous five-second startup window stopped the Intel
  macOS smoke test before it called Tenet. Version 0.12.0 built all four binaries but published no release assets;
  this release includes its changes.

## v0.12.0

- Trace schema version 2 uses snake_case provider failure kinds and records `request.rate_limited` when the
  provider's shared rate limit prevents a request from completing.
- Error messages quote each value they name, as in `requires Tenet "0.12.0"; this is Tenet "0.11.0"` and
  `".tenet.lock": "packages/api" has an invalid hash`, and print a cause after a colon in full. A suggested command
  keeps its subcommand unquoted, as in `tenet contracts diff "PATH"`. A script that matched the old unquoted text must
  match the quoted form.
- A cached answer is reused only when the provider reported the requested model revision for it, as well as for the
  same Tenet version, provider, questions, and input. `.tenet/answers.jsonl` lines are now format 2 and carry the Tenet
  version and provider beside the key. A check skips the format 1 lines that Tenet 0.11.0 and earlier wrote, since no
  later Tenet could reuse them, and asks again.
- `tenet status --prune-cache` removes the cached answers this Tenet cannot reuse: lines in another format or from
  another Tenet version, and answers a later `--fresh` check replaced. It reports how many it removed on stderr, and
  the review log and status output stay unchanged.
- The root `.tenet.lock` can list separate projects: `"projects": ["tests/fixtures/*/project"]` holds glob patterns,
  relative to the project root, of directories that discovery skips as it skips a nested `.git`. Their contracts no
  longer block `contracts add` with a name already used, and no root contract governs their files, in a full check or
  a diff. Run `tenet --root DIR` to validate or check one of them. `check`, `export`, and `contracts list` and `show`
  now read this list from the lock, and `add`, `update`, and `remove` keep it. A lock that lists `projects` is version
  3; Tenet 0.11.0 refuses it and names the Tenet it needs.
- An HTTP 403 from the provider stops the check with exit 2, as 401 and 402 do, instead of failing each request and
  leaving its contract pending. All three say `credential rejected or key limit reached`.
- Tenet runs on ev-grep 0.8.1 and reads each failed request's kind from its typed error instead of its message.
  A 403 that names moderation now fails only its own request, with the new kind `moderation`, and the check goes on.
  An answer that fails validation on every attempt is now `invalid_response`, retryable, instead of `unknown`.
  `retryable` comes from ev-grep's retry table, so a 499 `interrupted` and a TLS `connection` failure are no longer
  retryable. A rate limit that outlasts the 15-second request budget fails the request at once as `rate_limited`.
  The [output docs](https://tenet-contracts.com/docs/output) list every kind.
- `contracts update` and `skills update` stop at the next major release: from `v9.2.0` they move to the highest `v10`
  tag, even when `v12.0.0` exists, so each major arrives as its own reviewed update. `--ref` still names any release,
  later or earlier, and a rollback merges local edits onto the older text. `outdated` names the majors a copy crosses
  and where `update` stops, as in `v9.2.0 -> v12.0.0 (crosses 3 majors; update stops at v10.1.0)`, and its JSON
  `newest` lists them in `majors`. The scheduled update workflow in the Guidance docs opens one pull request per major.
- `add`, `update`, and `remove` write `.tenet.lock` to a temporary file and rename it into place, so an interrupted
  write leaves the previous lock whole.
- `--trace PATH`, or `TENET_TRACE`, writes a JSON Lines trace of the run, or writes it to stderr with `-`. Its first
  record names the trace schema, the Tenet version, the source revision, and the environment (`local`, `ci`, or
  `release`, from `--trace-environment` or `TENET_TRACE_ENVIRONMENT`; the default is `ci` when `CI` is set). A
  `tenet.check` span records the exit code and, from a valid W3C `TRACEPARENT`, the caller's trace and span ids. Inside
  it are ev-grep's `provider.request`, `provider.attempt`, and `provider.wait` spans, Tenet's `request.failed` or `request.rate_limited` event for
  each failed request, and `check.stopped` for a failure that stops the check. Records hold kinds, statuses, counts,
  and durations, never contract text, file contents, prompts, keys, or provider messages. A trace changes no output.
- A check's trace nests a `tenet.contract` span for each contract and a `tenet.pair` span for each contract and file
  inside `tenet.check`. A `tenet.wait` span times each wait for a parallel slot. A `cache.hit` event marks each answer
  read from the cache, and `budget.exhausted` each request the `--max-requests` budget refuses. Both name the request
  as `file` or `combined`, and the spans name the contract and file.

## v0.11.0

- With `--state-dir`, the `check` summary names the revision's log in that directory, and errors about records or kept
  contents name the review state directory instead of `.tenet`.
- A library contract can ship tool configuration under `assets/<tool>/`, such as an oxlint rules file. `contracts add`
  copies each asset byte for byte into the installed contract's folder and records its hash in the lock entry's new
  `files` map. Installed assets are read-only. `validate` fails offline and names an asset that is missing or edited,
  and `update` refuses before writing anything while a selected contract has one. `update` replaces unedited assets
  and writes new ones; it refuses a local file in the way of a new one, and an asset removed upstream stays in place,
  leaves the lock, and makes `update` exit 1. `remove` deletes the locked assets with the contract, and `--keep-file`
  keeps them. `add --path` copies in missing assets and refuses one that differs from the release. Files the lock does
  not list stay yours, and Tenet never touches them. `add` and `update` refuse a library contract file other than
  `CONTRACT.md` and `assets/<tool>/` files instead of leaving it out.
- A contract that ships assets declares `requires-tenet: 0.11.0` in its frontmatter. Every command that reads
  contracts, including `add` with `--scope` or `--path` and `update`, refuses one that needs a newer Tenet and names
  the version it needs. Tenet 0.10.0 refuses an update to such a contract before writing anything, with
  ``unknown field `requires-tenet` ``.
- `contracts add`, `skills add`, and `update` refuse, before writing anything, a file that Git ignores, and name the
  ignore rule, because Git would never commit it and every other clone would fail `validate`. `remove` refuses
  uncommitted changes to the files it would delete; `--keep-file` still drops only the lock entry. `add`, `update`,
  and `remove` therefore need the project to be a Git checkout.
- `tenet skills add`, `outdated`, `update`, `diff`, and `remove` install agent skills from a library and work like
  `tenet contracts`. `skills add tenet/NAME` copies the skill's folder to `.agents/skills/NAME`; `--dir DIR` and
  `--name LOCAL` choose another place, and `--path DIR` records an existing copy. It refuses a destination that exists
  or that Git ignores, and names the ignore rule. `--name` takes lowercase letters, digits, and single hyphens, at most
  64 characters. A skill's Markdown files merge like a contract; its other files are read-only. `validate` checks that
  each installed `SKILL.md` has a valid `name` equal to its folder and a `description`, and keeps every other
  frontmatter key. A project whose only recorded copies are skills passes `validate` without contracts of its own.
- `.tenet.lock` is written as version 2 only when a contract records `files` or the lock records `skills`. Other locks
  keep their version 1 bytes. A lock with a newer version fails with a message that names the Tenet it needs. A lock
  that records only skills survives `contracts remove`, and `contracts update` then exits 0 instead of failing with
  `no contracts are recorded`.
- Hashes in a lock entry's `files` read CRLF line endings as LF, so a checkout with `core.autocrlf` never fails
  `validate` for an installed asset or skill file. A contract's `hash` keeps its version 1 meaning, the exact bytes of
  its `CONTRACT.md` without the `name` value, so every hash a lock already stores keeps its meaning and a version 1
  lock stays byte-identical.
- `outdated` exits 1 when an installed file changed, was added, or was removed upstream, or a read-only file is edited
  or missing. It lists each changed or edited file under its copy. `outdated --json`, `update --json`, and
  `diff --json` add a `files` field with the same information; their format stays version 1.
- `contracts list --base REF` counts a change to any file in a `.contracts/NNN-name/` folder as a change to that
  folder's contract, so the full-check job in the guidance re-checks a contract whose update changed only an asset.

## v0.10.0

- `--state-dir DIR`, or `TENET_STATE_DIR`, keeps review state in `DIR` instead of `.tenet/` in the project root, so a
  reviewer can check a read-only checkout. Every review command reads the directory it names.
- A model request that fails after Jev's attempts no longer makes `check` exit 2. Its file is `error`, its contract
  stays pending, and the exit code follows the review, so a check whose only problem is a failed request exits 4.
  Rerunning the check sends only the failed requests, because every answer received is cached. `check` still exits 2 for
  invalid arguments or configuration, unreadable review state, and capture failures. A record still settles a contract
  whose request failed. Credentials the provider rejects (HTTP 401 or 402), and an endpoint or model it does not have
  (HTTP 404, 405, or a redirect), now stop the check at the first such request and exit 2. If a script retried on exit
  2, retry when the summary's `retryable_failures` is above 0 instead.
- `check --dry-run` predicts exactly the requests a check would send. Its summary keeps `requests`, every request the
  check needs, and adds `cached`, how many of them `.tenet/answers.jsonl` already answers; a check sends the rest, and
  the `--max-requests` warning counts only those. It accepts `--fresh` to predict as if nothing were cached.
- `--context PATH:START-END` supplies only those lines of a file, counted from 1 and inclusive, to `check` and `export`;
  repeat it for more ranges. The model receives each line with its number, after a note that names the supplied ranges
  and the file's line count. In one review, two files of 104,922 and 70,421 bytes exceeded the context limit whole; 9
  ranges of 154 lines fit, and the combined input grew from 29,821 to 39,246 bytes. Different ranges are different
  inputs, so they send new requests and need their own records. A record cites only the supplied lines of an excerpt.
  JSONL `context` lists `excerpts`, `show --json` files list `excerpt` lines, `log --json` revisions repeat each range
  in `context`, and evidence packets add `excerpts` and keep complete sources.
- Lines of a selected file named with `--context PATH:START-END` take the place of its resulting contents wherever Tenet
  leaves them out for size and the lines fit: in the file's own check and in the combined assessment, beside the patch. Before, only other
  files' checks received them. In one review, 74 lines of a 57,490-byte file reached its own check, which had seen only
  its patch, and the combined input grew from 29,821 to 35,364 bytes with 28 lines of another file. The lines are part
  of the review input, so a record of some lines does not settle a check of others; a record may still cite any line of
  a selected file. JSONL `context` lists the selected file in `excerpts` when its lines were used, and `show --json`
  lists them as the file's `excerpt`.
- `status`, `show`, and `record` no longer exit 2 when a `--context` file changed after the check so that it no longer
  holds its named lines, was deleted, or exceeds the 64 KiB context limit. The contract is pending with changed inputs,
  and `show` names a file that no longer holds its lines. `check` and `export` still refuse such context.
- `show --pending --json` prints every pending contract as `show --json` does, without patches, and each changed file's
  patch once, under `version: 2`.
- `docs/json.md` documents every command's JSON format and version, and what can change without a new version.
- Each failed request reports a `failure` object with a stable `kind`, such as `rate_limited` or `authentication`, and
  `retryable`, which says whether a rerun may answer it. File `result` events and conclusions carry it, and the summary
  counts `request_failures` and `retryable_failures`. With `--json`, each failed request and any fatal error also print
  a line to stderr. The default reporter counts a contract's other files that could not complete.
- Diff checks report changed files that no contract governs. `check` and `check --dry-run` summaries and `contracts list
--base REF --json` include `coverage` with `changed_files`, `ungoverned_files`, and `governed`, which is false when no
  contract applies to the change. The default reporter prints `No contract governs this change: N changed files` or
  names the ungoverned files. Such a check still exits 0, and needs no credential. Files in a `.contracts` folder count
  as contract changes.
- `check --dry-run` shows a renamed file's previous path, as `previous_path` in JSON.
- The 64 KiB `--context` limit measures what the model receives: each file's resulting contents, or the numbered lines
  of an excerpt. It measured prior contents and patches, which context never sends. A full check accepted context of any
  size and then left each file check carrying it incomplete, and a diff measured a modified file by its prior contents
  plus its patch.

## v0.9.0

- Diff checks ask whether the change introduces, extends, or worsens a violation compared with the before contents,
  not whether the resulting code violates the contract. A violation the base already had no longer fails an unrelated
  edit to the same file. Another instance, a copy, or a violation created by moving code still fails. Full checks are
  unchanged.
- Large changes still reach the model. When a file input exceeds 64 KiB, Tenet leaves out its prior and then its
  resulting contents while the patch still shows the change. The combined input also counts omitted inventory paths
  per directory and leaves out the contents of the largest changed files. `omitted` and `context` list each reduction.
- File checks run even when the combined input cannot fit. A file check that finds a violation fails the contract with
  `file_violation` when the combined assessment is uncertain or cannot run; otherwise the contract stays unresolved.
- Skip empty, binary, non-UTF-8, and symbolic-link files instead of exiting 2. They stay in the inventory, and
  `export` lists them as `unreadable`. A file whose patch alone exceeds the limit is `incomplete`. `check --dry-run`
  reports empty files as skipped too.
- Report `violation`, the model's probability of a violation, in place of routing confidence in conclusions, the
  review log, and `status`. `status` suggests the pending contract the model leans hardest toward violating first.
- `check --dry-run` reports each contract's combined input size and reductions, and exits 2 only for execution errors.
  Its summary predicts the requests a check would send and counts contracts whose combined input exceeds the limit
  after reduction, and it warns on stderr when the prediction exceeds `--max-requests`. A 94-file change predicts
  1,022 requests, 17 of 28 combined inputs over the limit; commit 521c054 predicts 1,051. A 2-file change predicted 41
  and sent 41. A diff with no changes prints `No changes since BASE; nothing to check.` A check that reaches the budget
  says how many requests it did not send, and the summary's `over_budget` counts them.
- Context summaries count omitted inventory files instead of listing them, and file results drop `source_hash`.
  Verbose file states read `NOT APPLICABLE` and `UNCERTAIN`, matching JSON.
- Discover files in folders named `target`, `node_modules`, `dist`, `out`, `.context`, and `.agents` at any depth.
  Only `.git`, `.tenet`, `.tenet.lock`, `.env`, and `.env.*` are excluded by name; ignore files exclude everything
  else. Nested repositories and worktrees, such as `.claude/worktrees/`, are skipped instead of failing on duplicate
  contract names. A source folder such as `src/out/` is no longer skipped. Add build output to `.gitignore` or `.ignore` if
  it is not already listed there.
- Add an optional `paths` frontmatter list of glob patterns, relative to the contract's scope directory. A contract with
  `paths` assesses, inventories, and exports only matching files, and `contracts list --for` reports it only for them. A
  pattern that starts with `!` excludes the files it matches, such as a committed lockfile that ignore files cannot hide
  from a diff; a list of only exclusions governs every other file. Files inside `.contracts` are subjects only for a
  pattern that names `.contracts`. A diff that changes none of a contract's files, and not the contract, concludes
  `unaffected` without a model request. `tenet validate` rejects an empty list and absolute, parent-relative, or invalid
  patterns, including exclusions.
- A positional selection no longer runs a contract that governs none of the selected files. `check` and `export`
  warn on stderr when a selected path yields nothing to assess, instead of exiting 0 silently.
- Evidence packets move to `version: 2`. `inventory` lists only files the exported contracts govern, and the
  top-level `omitted_files` list is removed; each contract keeps its own `omitted_files`.
- Keep a review on the commit `check --base` resolved. `status` no longer resolves the ref again, so committing the
  change keeps its pending and recorded contracts. The review's label names the base commit and selected paths, and
  `status` says when the working tree has no changes. `status --base REF` reports the review against that commit and
  exits 4 when no check compares the working tree with it. An unknown `--base` names the ref instead of Git's
  `Needed a single revision`.
- A diff check's input no longer includes the list of files in each contract's scope, because a diff assumes the base
  complies. Rebasing onto a base that only gains an unrelated file keeps conclusions and records: in a 17-contract
  change rebased onto a base that added `workspaces/core/NOTES.md`, `check --no-model` reused 0 of 17 conclusions and
  neither record before, and 17 of 17 and both records after. Full checks still include the list, so a new file in
  scope leaves a contract pending. Diff records made before this change show as outdated once; check and record again.
- Checks against the same base commit form one review. A later check replaces an earlier assessment of a contract only
  when it selects every earlier path or the contract's whole scope; otherwise both stand, and the contract is settled
  only when each is. `status` notes an earlier check's paths, and `show` and `record` take them after the name. In a
  diff review, a check that names one contract leaves the change's other contracts `not_checked`.
- Show records that override the model. `check` and `status` print `recorded ID over model failed · violation N%` and
  count contracts settled by a record; `status --json` adds `model_violation`, `model_answer`, `selection`, and
  `min_confidence`. An unresolved row shows the model's lean, as in `leans no violation · confidence 0.56 < 0.8`, and
  logged conclusions keep the answer's choice and confidence.
  `check --no-model` rows and JSONL `contract_finished` events carry the reused conclusion, with `cached: true`.
  The summary's duration covers the whole check, from discovery to the review update, so `--no-model` no longer
  reports 0.00 s.
- `record` accepts evidence only in files the check assessed, under the `--context` path rules, with or without a
  leading `./`. In a diff, a favorable record must cite a line the change wrote, a line beside one, or a file it deleted
  or emptied, and one over the model's `failed` must also cite a file the model flagged. When the diff changed none of
  the contract's files, a favorable record instead needs a `verified` full check of the same contract text. Messages are
  limited to 4 KiB of text without control, bidirectional, or line separator characters other than newlines and tabs.
  `record` names the record it replaces when the conclusions differ. Reading the log rejects a record line that
  `record` would refuse, names the line, and says to move `.tenet` aside, run `check`, and record the review again;
  records that 0.8.0 wrote are checked only for the revision and input they name. JSON errors carry the full cause.
- `check`, `status`, `show`, `record`, and `log` exit 2 while Git tracks a file in `.tenet/`, and say how to untrack
  it.
- A diff that adds or edits a contract leaves it pending as `contract_changed` despite a favorable answer. `check`,
  `status`, and the JSONL `begin` event list contract documents the diff deletes, including one moved to a path that
  is not a contract.
- Each revision records `--min-confidence`; `status`, `show`, and `log` print a threshold other than 0.8.
- Each revision stores its captured files once, and its assessments refer to them. A 58-contract check of this
  repository logs 198 KB instead of 1.85 MB. Diff revisions also record each file's changed lines. Tenet reads 0.8.0
  logs and appends the new format to them; Tenet 0.8.0 cannot read a log 0.9.0 has written. `.tenet/blobs` no longer
  keeps files over 1 MiB. Commands read the log once: at 12,500 revisions, `status` takes 0.8 s instead of 12.6 s and
  `log` 0.8 s instead of 71 s.
- For a scope over 20 files, `show` counts files and file results by kind and lists only those that need attention,
  naming five unreadable files and counting the rest. It lists the latest five records and assessments; `log NAME`
  lists the rest. `show --pending` prints every pending contract and their shared change once. `show --json` and `log --json` move to
  `version: 2`, and `show --json` lists the scoped files once instead of in every assessment.
- `status` suggests the check command, with the review's base commit, contract, and context, for contracts captured
  without a model. In a diff review, `show` prints each file's change once. `tenet log | head` prints no broken-pipe
  error.
- The Reviews page's Claude Code recipe pins the session's starting commit, and its stop hook runs `status --base`
  without a model. It blocks once per stop, using Claude Code's `stop_hook_active`, while a contract is pending or the
  review cannot be read. The page states that the hook is a reminder, not enforcement.
- `contracts add --source tenet=PATH` says that `tenet` always names the public library and suggests another alias,
  instead of claiming `.tenet.lock` records it when no lock exists.

## v0.8.0

- Keep review state in `.tenet/`, which ignores itself. Each `check` appends a revision to `events.jsonl` with every
  contract's exact input and conclusion. Unchanged requests reuse answers from `answers.jsonl`; `--fresh` asks again.
- Add `tenet status`, `show`, `record`, and `log`. `status` reports each contract settled or pending without writing or
  calling a model. `record` settles a contract's current input with a conclusion, cited lines, and a message, and
  refuses input that changed after the latest check. An outdated record shows the changes since it was made.
- A model's `failed` or `unresolved` conclusion stays pending until a record settles it. `check` and `status` exit 4
  while any contract is pending, 1 for a recorded failure, and 3 for a recorded `unresolved` conclusion.
- Add `check --no-model` to capture a revision without credentials or requests.
- Rename `tenet evidence` to `tenet export` and `tenet contracts view` to `tenet contracts show`. The packet format is
  unchanged. JSONL output moves to version 4 with each contract's `state` and the summary's `revision` and `pending`.
- Trust the operating system's certificate store as well as bundled roots, through ev-grep 0.6.3. Checks behind a
  TLS-inspecting proxy no longer fail with `Jev transport failed`; `SSL_CERT_FILE` and `SSL_CERT_DIR` apply when set.

## v0.7.0

- Install shared contracts with `tenet contracts add tenet/NAME --scope DIR`. Contracts come from the public
  [tenet-contracts](https://github.com/macromackie/tenet-contracts) library or any Git source registered with
  `--source ALIAS=URL`. A committed `.tenet.lock` records each copy's release, commit, and content hash.
- Take library releases with `tenet contracts outdated` and `tenet contracts update`. Unedited copies are replaced,
  edited copies merge three ways, and overlapping edits leave diff3 conflict markers with exit 1.
  `tenet contracts diff` and `tenet contracts remove` inspect and drop copies.
- `tenet validate` rejects unresolved conflict markers in contracts and checks `.tenet.lock`. Discovery skips the lock,
  and `check` and `evidence` never read it.

## v0.6.6

- Classify oversized source files, including the base revision, as unresolved `context_too_large` instead of an
  unavailable-source error. Preserve the path and byte limit without truncating source or spending model requests.
  Unreadable and binary source still report execution errors.

## v0.6.5

- Limit diff contract discovery to scopes containing changed or renamed files. A malformed contract in an unrelated folder no longer blocks the diff's inventory or check.
- Keep validation strict for affected scopes, explicit named contracts, and repository-wide validation.

## v0.6.4

- Size-check complete contract context before file assessments. Oversized scopes remain unresolved without spending model requests, preserving budget for other contracts.
- Retain actual and allowed bytes, source scope, and evidence identity on oversized-context results. Captured source failures still block execution and name the affected file.
- Reuse the prepared evidence for the final assessment. Model questions, fitting inputs, confidence routing, and request limits are unchanged.

## v0.6.3

- Reduce repeated inventory paths in combined assessments by using directory trees when they encode to fewer bytes.
  Smaller inventories retain expanded path lists, and tree nesting is bounded.
- Preserve exact inventory, selected, supporting, and omitted paths alongside complete captured source and changes.
  JSONL scope diagnostics and the version 1 offline evidence format are unchanged; combined input sizes and hashes
  reflect the chosen encoding. Model questions, confidence routing, and request limits are unchanged.

## v0.6.2

- Speed up scope checks for large file selections and avoid repeated scope calculations during JSON dry runs.
  Selected files, scope classifications, and report contents are unchanged.

## v0.6.1

- Retain every selected captured source in combined assessments, including files classified as not applicable.
  Oversized combined inputs remain unresolved instead of dropping source to fit the request limit.
- Preserve a routed file violation when its relevance answer disagrees. A contrary combined no-violation answer
  reports unresolved with the conflicting files; both raw answers remain visible.
- Existing prompts, confidence policy, requested scopes, and input limits are unchanged.

## v0.6.0

- Export review inputs offline with `tenet evidence`: complete contracts, captured before/after source, content hashes,
  selected and supporting paths, and omissions. The JSON packet defaults to a 1 MiB limit; no model call is made.
- Capture source once per run and reuse the same contents or read errors across file and combined assessments.
  Capture has a fixed 64 MiB aggregate payload bound and fails before assessment when exceeded. Sequential capture
  is not an atomic filesystem snapshot.
- Honor `.ignore` for untracked diff inputs while retaining tracked changes, deletions, renames, and source inside
  newly added nested repositories.
- Use ev-grep 0.6.1. Existing model prompts and the default confidence floor are unchanged.
- Rust API: call `Plan::capture().await?` and obtain file inputs from its `EvidencePacket`. Use
  `Plan::export_evidence(max_bytes).await?` for the offline JSON representation.

## v0.5.0

- Assess selected files together with explicit helper context. Per-contract scope recognizes complete nested selections;
  favorable partial selections report `clear` without claiming full verification.
- Apply configurable `--min-confidence` (default 0.8) consistently. Preserve raw model answers and separate routing
  reasons instead of promoting weak answers to file passes or failures.
- Report unresolved claims through exit 3. Ordinary output includes scope, reasons, and candidate paths. JSONL v3
  records selected, supporting, and omitted source alongside the combined assessment.
- Keep combined diff evidence complete with before contents and patches; deduplicate explicit supporting source.
- Use ev-grep 0.5.0's raw assessment API and content-derived prompt identities.

## v0.4.7

- Validate complete file inputs during credential-free dry runs and before counting model requests. Oversized inputs report byte limits without truncating source.
- Add structured conclusion reasons and repository context sizes and omitted paths to JSONL reports, including provider failures.
- Clarify how reviewers combine targeted behavioral search, related implementations, and deterministic checks. Model questions and judgment policy are unchanged.

## v0.4.6

- Include conclusion reasons, raw model assessments, and evidence hashes in JSONL. Consumers can distinguish
  limited coverage, missing context, model uncertainty, and conflicting judgments without losing the original answer.
- Explain how to investigate unresolved results and preserve reports when supplying related context.

## v0.4.5

- Judge each file against the contract's stated scope, which may cover code, configuration, tests, or documentation.
  Notes that describe a product no longer fall outside a documentation contract.
- Send each resulting file to the model once. File-level inputs are 13–38% smaller on the evaluation fixtures.
- Use ev-grep 0.4.4, which retries a model response that fails validation, such as probabilities that do not sum to
  one, instead of ending the check with an execution error.
- Stop parsing `## Applies to` separately. The model reads it with the rest of the contract, and an empty section
  no longer fails validation.
- Document optional agent guidance, targeted questions with ast-grep and ev-grep, run-to-run variation, one concern
  per contract, and a JSONL gate that also fails on unresolved contracts.

## v0.4.4

- Ask relevance and violation questions together, with shared before/after context.
- Check independent contracts concurrently within one worker limit. Print final summaries in contract order.
- Keep unrelated source out of repository assessments and surface conflicting file assessments as unresolved.
- Include request attempts, hedges, timing, and available usage in JSON reports.

## v0.4.3

- Use ev-grep 0.4.0 for the shared provider adapter.

## v0.4.2

- Reserve context space for required source and JSON metadata before adding optional neighboring files. Small changes in larger repositories can now reach the final assessment without optional context exhausting the request limit.

## v0.4.1

- Avoid duplicating complete added files as patches in model inputs.

## v0.4.0

- Read whole contract documents, including exceptions and project check instructions.
- Report contract assessments with model confidence in JSONL v2.
- List scoped contracts as JSON and add related files with `check --context`.
- Combine source across files before deciding a contract failed.
- Evaluate repository fixtures with optional related-file context.

## v0.3.1

- Use `--endpoint` or `TENET_ENDPOINT` to run checks through a trusted provider proxy.

## v0.3.0

- `check --base REF` assesses before/after changes under a valid-base assumption. It replaces `--changed-since`. Full checks also assess repository context, including missing required files.
- `check --snapshot DIR --patch FILE` checks a copied repository without modifying the original.
- `eval FIXTURES` runs repositories and patches against expected contract conclusions. Use `--case` to select a case and `--validate` to check fixtures offline. Reports are saved under `.tenet/evals/`.
- Terminal output shows one result per contract with steady progress. Only failures include requirement snippets. Use `--reporter verbose` for file judgments.
- Unresolved contracts exit 0. Failures exit 1; execution errors and incomplete checks remain nonzero. Evaluation mismatches exit 0 unless `--strict` is set.

See [Evaluation](https://tenet-contracts.com/docs/evaluation) and [Output](https://tenet-contracts.com/docs/output) for the updated formats.
