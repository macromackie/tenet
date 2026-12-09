/** Types of the fix loop: targets, patches, the ports it calls, and what it keeps. */

import type { Option } from 'effect';
import type { Clause, Contract, Edit, Finding, Keeper, RunAgent, RunChecks, Tool } from '../../protocol/index.mts';

/** One bug to fix: a clause of a contract, with the findings that show where it is violated. A candidate is one. */
export type FixTarget = { readonly clause: Clause; readonly contract: Contract; readonly findings: readonly Finding[] };

/** A patch the lead wrote. Edit paths are relative to the project root. No edits means "no fix". */
export type Patch = { readonly edits: readonly Edit[]; readonly summary: string };

/**
 * A fix that every affected keeper and the fixed suite accepted. `covered` are later targets of a contract in
 * `acceptedBy`: its keeper found every clause holding on this fix, so they need no patch of their own.
 */
export type KeptFix = {
  readonly acceptedBy: readonly string[];
  readonly covered: readonly FixTarget[];
  readonly edits: readonly Edit[];
  readonly summary: string;
  readonly target: FixTarget;
};

/** The outcome of fixing one bug. */
export type FixOutcome =
  | { readonly costUsd: number; readonly fix: KeptFix; readonly kind: 'kept' }
  | { readonly costUsd: number; readonly kind: 'dropped'; readonly reason: string };

/** A fix that was dropped, and why. */
export type DroppedFix = { readonly reason: string; readonly target: FixTarget };

/** Input of the port that finds a contract's keeper. */
export type ReadKeeperInput = { readonly contract: string };

/** Finds the keeper of a contract by name. The keeper folder supplies it. */
type ReadKeeper = (input: ReadKeeperInput) => Keeper;

/** How the fixed suite ended. `output` is the tail of its output. */
export type SuiteRun = { readonly hasPassed: boolean; readonly output: string };

/** Input of the port that runs the fixed suite. Edit paths are relative to the project root. */
export type RunFixedSuiteInput = { readonly edits: readonly Edit[] };

/** Runs the fixed suite in the sandbox on the project with these edits applied. The runner supplies it. */
export type RunFixedSuite = (input: RunFixedSuiteInput) => Promise<SuiteRun>;

/**
 * What every step of the fix loop needs. `contracts` are every contract of the run, `read` and `run` the lead's tools,
 * `model` the lead model, `runChecks` the deterministic script runner (`fixed-surface` fails closed without it), and
 * `runSuite` none when no suite is configured.
 */
export type FixContext = {
  readonly contracts: readonly Contract[];
  readonly model: string;
  readonly read: Tool;
  readonly readKeeper: ReadKeeper;
  readonly root: string;
  readonly run: Tool;
  readonly runAgent: RunAgent;
  readonly runChecks?: RunChecks;
  readonly runSuite: Option.Option<RunFixedSuite>;
};

/** The file contents of a patch: each touched path with its text before and after, in the order first touched. */
export type PatchedFiles = ReadonlyMap<string, { readonly after: string; readonly before: string }>;

/** What the fix loop did: the fixes it kept, in order, the ones it dropped, and what the lead's jobs cost. */
export type FixReport = { readonly costUsd: number; readonly dropped: readonly DroppedFix[]; readonly kept: readonly KeptFix[] };
