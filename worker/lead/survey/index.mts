/**
 * The survey: sorting a project's code into pieces of four kinds, ordered from the leaves of the import graph up.
 * It also holds what every lead job shares: running one agent job to an accepted submission, and project paths.
 */

export { sortPieces } from './sort-pieces.mts';
export { CONTRACTS_FOLDER } from './constants.mts';
export {
  acceptDecoded,
  type AcceptInput,
  type LeadJobOutcome,
  type LeadPorts,
  listIf,
  readShownFiles,
  rejectProblems,
  runLeadJob,
  type ShownFile,
  showFile,
  SubmissionRejected,
} from './job/index.mts';
export { buildPathIndex, type ContractHome, type PathIndex, readContractDirectory, resolvePath } from './paths/index.mts';
export type { Exemption, KindPiece, Piece, PieceImport, Sorted, SortPiecesInput } from './types.mts';
