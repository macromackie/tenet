/** Types of placing a required clause: the request, what the place model submits, and what placing returns. */

import type { Option } from 'effect';
import type { AgentFailure, Contract, ContractChange, Question } from '../../protocol/index.mts';
import type { Composed } from '../draft/index.mts';
import type { ContractHome, LeadPorts } from '../survey/index.mts';

/**
 * Input of `placeClause`: the payload of `tenet require` and the run's context. `sentence` is kept byte for byte.
 * `path` is none when the person gave no path. `files` is every project file. `home` decides where a new contract goes.
 */
export type PlaceClauseInput = LeadPorts & {
  readonly by: string;
  readonly contracts: readonly Contract[];
  readonly files: readonly string[];
  readonly home: ContractHome;
  readonly on: string;
  readonly path: Option.Option<string>;
  readonly sentence: string;
};

/** What the place model decides. */
type PlaceAction = 'add' | 'conflict' | 'new' | 'scope';

/** What the place model submits. `contract`, `clause` and `contradicts` are empty where the action takes none. */
export type PlaceSubmission = {
  readonly action: PlaceAction;
  readonly clause: string;
  readonly contract: string;
  readonly contradicts: readonly string[];
  readonly reason: string;
};

/** A notes file with one more `## Scope` line, for the CLI to write. `path` is relative to the project root. */
export type ScopeNote = { readonly contract: string; readonly notes: string; readonly path: string };

/**
 * The outcome of placing a clause.
 * - `added`: the one `add_clause` change to an existing contract.
 * - `created`: a new contract for the path that starts with the clause.
 * - `scoped`: the sentence is an exception, filed in a contract's notes instead of becoming a clause.
 * - `asked`: the sentence contradicts a stated or pack clause, so a person decides.
 * - `invalid`: the sentence breaks the clause format, or nothing can hold it. No model was asked.
 * - `failed`: the agent job ended with no accepted decision.
 */
export type Placed =
  | { readonly changes: readonly ContractChange[]; readonly contract: string; readonly costUsd: number; readonly placed: 'added' }
  | { readonly composed: Composed; readonly costUsd: number; readonly placed: 'created' }
  | { readonly costUsd: number; readonly note: ScopeNote; readonly placed: 'scoped' }
  | { readonly contract: string; readonly costUsd: number; readonly placed: 'asked'; readonly question: Question }
  | { readonly costUsd: number; readonly placed: 'invalid'; readonly problems: readonly string[] }
  | { readonly costUsd: number; readonly failed: AgentFailure; readonly placed: 'failed' };
