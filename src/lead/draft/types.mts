/** Types of drafting: the piece a contract is drafted for, what the model submits, and what a draft returns. */

import type { Option } from 'effect';
import type { AgentFailure, Contract, ContractChange, DraftClause, Kind } from '../../protocol/index.mts';
import type { ContractHome, LeadPorts, PieceImport } from '../survey/index.mts';

/**
 * The piece a contract is drafted for. `files` are project files, relative to the project root. `kind` is none when
 * no survey sorted the piece, as for `tenet require` on a path with no contract, and the model then picks it.
 */
export type DraftPiece = {
  readonly files: readonly string[];
  readonly imports: readonly PieceImport[];
  readonly kind: Option.Option<Kind>;
  readonly path: string;
};

/**
 * Input of `composeContract`. `contracts` are the contracts on disk and `drafted` the ones drafted earlier in this
 * run. `files` is every project file. `required` is a stated clause a person gave, which the contract starts with.
 * `home` decides where the new contract's folder is.
 */
export type ComposeContractInput = LeadPorts & {
  readonly contracts: readonly Contract[];
  readonly drafted: readonly Contract[];
  readonly files: readonly string[];
  readonly home: ContractHome;
  readonly piece: DraftPiece;
  readonly required: Option.Option<DraftClause>;
};

/** A drafted contract: the `create` change for the CLI, and the parsed value the rest of the run uses. */
export type Composed = { readonly change: ContractChange; readonly contract: Contract };

/** The outcome of drafting one piece. */
export type ComposeOutcome =
  | { readonly composed: Composed; readonly costUsd: number }
  | { readonly costUsd: number; readonly failed: AgentFailure };

/** One clause as the draft model submits it. `from` is empty for an observed clause. */
export type SubmittedClause = {
  readonly from: string;
  readonly prose: string;
  readonly sentence: string;
  readonly source: string;
};

/** What the draft model submits. */
export type DraftSubmission = {
  readonly clauses: readonly SubmittedClause[];
  readonly description: string;
  readonly governs: readonly string[];
  readonly kind: Kind;
  readonly name: string;
  readonly title: string;
};
