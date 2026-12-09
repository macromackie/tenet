/** Types of the survey: pieces, the ports every lead job uses, and what a survey returns. */

import type { Option } from 'effect';
import type { AgentFailure, Contract, Kind } from '../../protocol/index.mts';
import type { LeadPorts } from './job/index.mts';

/** What a piece imports: another piece of this survey, by path, or code an existing contract governs, by name. */
export type PieceImport = { readonly contract: string } | { readonly piece: string };

/** The kind of a piece as the `piece` event carries it. */
type PieceKind = Kind | 'exempt' | 'mixed';

/** One part of a proposed split of a `mixed` piece. */
type SplitPiece = { readonly kind: Kind; readonly path: string };

/**
 * One piece: one file or one folder. `files` are the project files it covers, relative to the project root. A folder
 * piece covers every project file under its folder.
 */
export type Piece = {
  readonly files: readonly string[];
  readonly imports: readonly PieceImport[];
  readonly kind: PieceKind;
  readonly path: string;
  readonly reason: Option.Option<string>;
  readonly split: readonly SplitPiece[];
};

/** A piece of one of the four kinds, which gets a contract. */
export type KindPiece = Omit<Piece, 'kind'> & { readonly kind: Kind };

/** One `[[exempt]]` entry of the settings. */
export type Exemption = { readonly path: string; readonly reason: string };

/**
 * Input of `sortPieces`. `files` is every project file and `paths` the paths the person named, both relative to
 * `root`. An empty `paths` means the whole project. `contracts` are the contracts on disk, never the fixed ones.
 */
export type SortPiecesInput = LeadPorts & {
  readonly contracts: readonly Contract[];
  readonly exempt: readonly Exemption[];
  readonly files: readonly string[];
  readonly includeMixed?: boolean;
  readonly paths: readonly string[];
  readonly root: string;
};

/**
 * What a survey found. `pieces` holds every piece, in the order the `piece` events went out. `order` holds the pieces
 * of the four kinds, leaves of the import graph first. `failure` is the agent failure that stopped the survey early.
 */
export type Sorted = {
  readonly costUsd: number;
  readonly failure: Option.Option<AgentFailure>;
  readonly order: readonly KindPiece[];
  readonly pieces: readonly Piece[];
};

/**
 * The files of one survey job. All come from one folder. `isWhole` is true when the job holds every surveyed file of
 * that folder, which is when the folder itself may become a piece. `part` counts the jobs of one folder from 0.
 */
export type Batch = {
  readonly files: readonly string[];
  readonly folder: string;
  readonly isWhole: boolean;
  readonly part: number;
};

/** One piece as the survey model submits it. */
export type SubmittedPiece = {
  readonly imports: readonly string[];
  readonly kind: Kind | 'mixed';
  readonly path: string;
  readonly reason: string;
  readonly split: readonly SplitPiece[];
};

/** What the survey model submits for one batch. */
export type SurveySubmission = { readonly not_code: readonly string[]; readonly pieces: readonly SubmittedPiece[] };

/** A subfolder and how many surveyed files it holds. */
export type FolderCount = { readonly files: number; readonly folder: string };
