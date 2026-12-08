/** Shared closed value sets of the contract format. */
import { Schema } from 'effect';

export {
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
  Settings,
  Source,
  State,
} from '../../protocol/index.mts';
export type { Answer } from '../../protocol/index.mts';

/** How far a fix may reshape code: not at all, through adapters, or freely. */
export const Reshape = Schema.Literals(['adapters', 'free', 'off']);

/** How far a fix may reshape code. */
export type Reshape = typeof Reshape.Type;
