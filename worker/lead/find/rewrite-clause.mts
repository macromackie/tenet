import { Option, Result } from 'effect';
import type { RunAgent, Tool } from '../../protocol/index.mts';
import { MAX_SENTENCE_CHARS, REWRITE_JOB, REWRITE_SUBMIT_TOOL } from './constants.mts';
import { describeCandidate } from './describe-candidate.mts';
import { REWRITE_INSTRUCTIONS } from './rewrite-prompt.mts';
import { RewriteSubmission } from './rewrite-submission.mts';
import { buildSubmitTool, decodeSubmission } from './submit/index.mts';
import type { FoundCandidate } from './types.mts';

/** Input of `rewriteClause`. `why` is the second reader's reason, and `model` the lead model. */
type RewriteClauseInput = {
  readonly candidate: FoundCandidate;
  readonly model: string;
  readonly read: Tool;
  readonly runAgent: RunAgent;
  readonly why: string;
};

/** A rewrite's outcome: a new sentence, none for drop, or why the job failed. */
export type Rewrite = { readonly costUsd: number; readonly sentence: Result.Result<Option.Option<string>, string> };

const DROPPED = Option.none<string>();
const DROP = Result.succeed(DROPPED);

/** A sentence the contract format accepts: at most 200 characters, ending with a full stop. */
function readSentence(submission: RewriteSubmission): Result.Result<Option.Option<string>, string> {
  if (submission.action === 'drop') {
    return DROP;
  }

  const { sentence } = submission;

  if (sentence.length > MAX_SENTENCE_CHARS || !sentence.endsWith('.')) {
    return Result.fail('the rewritten sentence is longer than 200 characters or does not end with a full stop');
  }

  const kept = Option.some(sentence);

  return Result.succeed(kept);
}

/**
 * The lead's rewrite of an observed or derived clause that the second reader found intended: one lead job with the
 * read tool that submits a new sentence today's code satisfies, or `drop`.
 */
// ast-grep-ignore: function-verbs-typescript -- The lead's brief names this job `rewriteClause`, after the clause rewrite it performs.
export async function rewriteClause({ candidate, model, read, runAgent, why }: RewriteClauseInput): Promise<Rewrite> {
  const submit = buildSubmitTool({ description: 'Submit the rewritten clause, or drop.', name: REWRITE_SUBMIT_TOOL, schema: RewriteSubmission });
  const described = describeCandidate({ candidate });
  const message = `${described}\nThe second reader judged the code intended: ${why}`;
  const conversation = `lead/${candidate.contract.name}`;
  const outcome = await runAgent({ conversation, fork: true, instructions: REWRITE_INSTRUCTIONS, job: REWRITE_JOB, message, model, role: 'lead', submit, tools: [read] });
  const decoded = decodeSubmission({ outcome, schema: RewriteSubmission });
  const sentence = Result.flatMap(decoded, (submission) => readSentence(submission));

  return { costUsd: outcome.costUsd, sentence };
}
