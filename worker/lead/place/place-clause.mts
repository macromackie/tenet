/** Places the clause a person requires: in an existing contract, in a new one, in notes, or in a question. */

import { Option } from 'effect';
import { checkSentence } from '../draft/index.mts';
import { listIf } from '../survey/index.mts';
import { applyPlacement } from './apply-placement.mts';
import { decidePlacement } from './decide-placement.mts';
import { readPathPiece } from './read-path-piece.mts';
import type { PlaceClauseInput, Placed } from './types.mts';

type CheckRequestInput = Pick<PlaceClauseInput, 'contracts' | 'path' | 'sentence'>;

const NOWHERE = 'no contract exists and no path was given, so nothing can hold the clause: give a path';

/** The problems that keep any model from being asked. */
function checkRequest({ contracts, path, sentence }: CheckRequestInput): readonly string[] {
  const format = checkSentence({ label: 'the required sentence', sentence });
  const isNowhere = contracts.length === 0 && Option.isNone(path);

  return [...format, ...listIf({ isProblem: isNowhere, problem: NOWHERE })];
}

/**
 * Decides in one agent job where the sentence goes, and keeps it byte for byte as a stated clause by `by` on `on`.
 * Emits `add_clause` and a question per contradicted clause for an existing contract, `create` for a new one, or a `question` when the
 * sentence contradicts a stated or pack clause. An exception returns a `## Scope` notes line and emits nothing.
 */
export async function placeClause(input: PlaceClauseInput): Promise<Placed> {
  const { contracts, files, path, sentence } = input;
  const problems = checkRequest(input);

  if (problems.length > 0) {
    return { costUsd: 0, placed: 'invalid', problems };
  }

  const piece = Option.map(path, (named) => readPathPiece({ files, path: named }));
  const outcome = await decidePlacement({ contracts, piece, ports: input, sentence });

  if ('failed' in outcome) {
    return { costUsd: outcome.costUsd, failed: outcome.failed, placed: 'failed' };
  }

  return await applyPlacement({ answer: outcome.accepted, costUsd: outcome.costUsd, piece, request: input });
}
