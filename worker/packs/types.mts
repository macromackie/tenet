/** Types of the pack exam: the packs on disk, a contract synced the way `tenet scan` syncs it, and what an exam left. */
import { Data, type Option } from 'effect';
import type { Clause, Receipt, ReceiptEntry } from '../protocol/index.mts';

/** A failure that ends the pack exam, such as a job the worker could not finish or a missing model key. */
export class PackExamError extends Data.TaggedError('PackExamError')<{ readonly message: string }> {}

/** One pack folder under `workspaces/core/packs/`, as its `pack.toml` names it. */
export type Pack = { readonly folder: string; readonly name: string; readonly version: string };

/** One clause of a pack contract, with the argv of its `Check:` line when it is a script clause. */
export type PackClause = Clause & { readonly check: Option.Option<readonly string[]> };

/**
 * One contract of a pack, read from the pack source. `folder` is its folder in the pack, and `document` its
 * `CONTRACT.md` as sync writes it, with the `pack` key.
 */
export type PackContract = {
  readonly clauses: readonly PackClause[];
  readonly description: string;
  readonly document: string;
  readonly folder: string;
  readonly governs: readonly string[];
  readonly name: string;
  readonly pack: Pack;
  readonly receipt: Option.Option<Receipt>;
  readonly title: string;
};

/** A pack contract synced into a fresh project: `.contracts/<name>/` under `root`, with the pack's `lib/` copied in. */
export type Synced = { readonly directory: string; readonly document: string; readonly root: string };

/** How one clause came out: settled by script, by reading, failed, or not examined. */
export type Outcome = 'failed' | 'not_examined' | 'reading' | 'script';

/** The newest entry of one clause and how it came out. `problem` says what is wrong when it is not passing. */
export type ClauseResult = {
  readonly clause: PackClause;
  readonly entry: Option.Option<ReceiptEntry>;
  readonly outcome: Outcome;
  readonly problem: Option.Option<string>;
};

/** What the exam of one contract left: a result for every clause, in document order. */
export type ContractResult = { readonly contract: PackContract; readonly results: readonly ClauseResult[] };

/** The two modes of the tool. */
export type Mode = 'bless' | 'test';

/** What the tool was asked to do. `names` are pack or contract names; none means every one. */
export type Options = {
  readonly budgetUsd: number;
  readonly includeReading: boolean;
  readonly mode: Mode;
  readonly names: readonly string[];
  readonly readingJobs: number;
  readonly shouldRetryFailed: boolean;
};

/** One dollar budget shared by every reading job of a run. */
export type Budget = {
  /** What one job may spend now: an equal share of what is left among the jobs that may run at once. */
  readonly readShare: () => number;
  /** What the run has spent so far. */
  readonly readSpent: () => number;
  /** Counts what a job spent. */
  readonly recordSpend: (usd: number) => void;
};

/** The environments of the two kinds of job: without a model key for scripts, with one for readings. */
export type Envs = { readonly reading: Readonly<Record<string, string>>; readonly script: Readonly<Record<string, string>> };

/** What the tool reads from its own environment. The key's value is passed on and never printed. */
export type ToolEnv = {
  readonly baseUrl: Option.Option<string>;
  readonly home: string;
  readonly key: Option.Option<string>;
  readonly path: string;
};
