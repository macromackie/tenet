/** Shared vocabulary of the contracts layer: problems, names, hashes, lines, and value sets. */
export { hashBytes, hashFile, hashSet } from '../../cases/index.mts';
export { deriveClauseId, deriveQuestionId } from '../../protocol/index.mts';
export { attachHelp } from './attach-help.mts';
export { attachLocation } from './attach-location.mts';
export { buildIoProblem } from './build-io-problem.mts';
export { countCharacters } from './count-characters.mts';
export { findLineColumn, type LineColumn } from './find-line-column.mts';
export { formatProblem } from './format-problem.mts';
export { hashFiles } from './hash-files.mts';
export { hashOptionalFile } from './hash-optional-file.mts';
export { hashText } from './hash-text.mts';
export { isContractName } from './is-contract-name.mts';
export { isNotFoundError } from './is-not-found-error.mts';
export { isPackRef } from './is-pack-ref.mts';
export { ContractProblem, createProblem } from './problem.mts';
export { readOptionalText } from './read-optional-text.mts';
export { sliceLines } from './slice-lines.mts';
export { splitLines, type TextLine } from './split-lines.mts';
export {
  type Answer,
  Case,
  CasesFile,
  CheckEntry,
  Clause,
  Contract,
  ContractChange,
  DraftClause,
  Edit,
  Exam,
  ExamResult,
  Finding,
  Fix,
  Kind,
  Question,
  QuestionEffect,
  Reason,
  Receipt,
  ReceiptEntry,
  Reshape,
  Settings,
  Source,
  State,
} from './terms.mts';
