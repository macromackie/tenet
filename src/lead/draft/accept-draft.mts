/** Checks what a draft job submits. */

import { type Option, Schema } from 'effect';
import type { DraftClause } from '../../protocol/index.mts';
import { acceptDecoded, rejectProblems } from '../survey/index.mts';
import { checkClauses } from './check-clauses.mts';
import { checkGoverns } from './check-governs.mts';
import { checkHeader } from './check-header.mts';
import { DraftAnswer } from './schemas.mts';
import type { DraftPiece, DraftSubmission } from './types.mts';

/** Input of `acceptDraft`. `files` is every project file, and `takenNames` every contract name in use. */
type AcceptDraftInput = {
  readonly files: readonly string[];
  readonly piece: DraftPiece;
  readonly required: Option.Option<DraftClause>;
  readonly scope: string;
  readonly takenNames: ReadonlySet<string>;
  readonly value: unknown;
};

const decodeAnswer = Schema.decodeUnknownResult(DraftAnswer, { onExcessProperty: 'error' });

/**
 * Decodes the submission and checks it: a free name, the piece's kind, three to seven checkable sentences that are
 * derived with evidence or observed and never stated, and `governs` that covers exactly the piece. Throws
 * `SubmissionRejected` naming every problem.
 */
export function acceptDraft({ files, piece, required, scope, takenNames, value }: AcceptDraftInput): DraftSubmission {
  const decoded = decodeAnswer(value);
  const answer = acceptDecoded({ decoded });
  const header = checkHeader({ answer, kind: piece.kind, takenNames });
  const clauses = checkClauses({ clauses: answer.clauses, required });
  const governs = checkGoverns({ files, governs: answer.governs, pieceFiles: piece.files, scope });

  rejectProblems({ problems: [...header, ...clauses, ...governs] });

  return answer;
}
