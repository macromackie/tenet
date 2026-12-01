import { Result } from 'effect';
import { buildSubmitTool, decodeSubmission } from '../find/index.mts';
import { applyOrder } from './apply-order.mts';
import { buildRankMessage } from './build-rank-message.mts';
import { RANK_CONVERSATION, RANK_JOB, RANK_SUBMIT_TOOL } from './constants.mts';
import { RANK_INSTRUCTIONS } from './rank-prompt.mts';
import { RankSubmission } from './rank-submission.mts';
import type { LoopPiece, RankContext, RankedPieces } from './types.mts';

/** Input of `orderByLikelyBug`. `pieces` are in fallback order. */
type OrderByLikelyBugInput = RankContext & { readonly pieces: readonly LoopPiece[] };

/**
 * Orders pieces by how likely each holds a bug: one lead job with no tools that submits an order of paths. When the
 * job fails, the pieces keep their fallback order.
 */
export async function orderByLikelyBug({ model, pieces, runAgent }: OrderByLikelyBugInput): Promise<RankedPieces> {
  const submit = buildSubmitTool({ description: 'Submit the paths, most likely to hold a bug first.', name: RANK_SUBMIT_TOOL, schema: RankSubmission });
  const message = buildRankMessage({ pieces });
  const outcome = await runAgent({ conversation: RANK_CONVERSATION, fork: true, instructions: RANK_INSTRUCTIONS, job: RANK_JOB, message, model, role: 'lead', submit, tools: [] });
  const decoded = decodeSubmission({ outcome, schema: RankSubmission });

  if (Result.isFailure(decoded)) {
    return { costUsd: outcome.costUsd, pieces };
  }

  const ordered = applyOrder({ order: decoded.success.order, pieces });

  return { costUsd: outcome.costUsd, pieces: ordered };
}
