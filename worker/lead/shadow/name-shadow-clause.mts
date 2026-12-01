/** The lead names the clause that a shadow candidate's disagreement breaks. */
import { Result, Schema } from 'effect';
import type { Clause, Contract, Failure, RunAgent } from '../../protocol/index.mts';
import { buildSubmitTool, decodeSubmission, type FoundCandidate } from '../find/index.mts';
import { SHADOW_CLAUSE_TOOL } from './constants.mts';

/**
 * Input of `nameShadowClause`. `candidate` is the shadow candidate as the comparison built it, and `clauses` the
 * clauses it may be reported against. `model` and `runAgent` are the lead's.
 */
type ReadChoiceInput = {
  readonly candidate: FoundCandidate;
  readonly clauses: readonly Clause[];
  readonly contract: Contract;
  readonly model: string;
  readonly path: string;
  readonly runAgent: RunAgent;
};

/** What the lead submits: the id of the clause the results break, or `none`, and why. */
const ClauseChoice = Schema.Struct({ clause: Schema.String, why: Schema.String });

/** What the lead submits. */
type ClauseChoice = typeof ClauseChoice.Type;

/** The answer that names no clause. */
const NO_CLAUSE = 'none';

const INSTRUCTIONS = [
  'You are the lead of Tenet. Clean versions of a function, written from its contract and docs without its body, agree',
  'with each other and disagree with the original on the inputs below. Name the clause of the contract that the',
  "original's results break. Answer from the clauses, the docs and the results only, and answer briefly.",
  '',
  `Submit with \`${SHADOW_CLAUSE_TOOL}\`: \`clause\` is the id of the first clause in the list that the original's`,
  `results break, even when later clauses break too, or \`${NO_CLAUSE}\` when every clause allows them. \`why\` says`,
  'in one sentence how the results break it.',
].join('\n');

/** The text of a failure: the harness output of a comparison, or a reading's reason. */
function readResults(failure: Failure): string {
  switch (failure.by) {
    case 'check': {
      return failure.output;
    }
    case 'reading': {
      return failure.why;
    }
  }
}

type BuildMessageInput = Pick<ReadChoiceInput, 'candidate' | 'clauses'>;

/** The clauses to choose from, and the inputs with the original's and the clean versions' results. */
function buildMessage({ candidate, clauses }: BuildMessageInput): string {
  const listed = clauses.map((clause) => `- \`${clause.id}\`: ${clause.sentence}`);
  const read = candidate.failures.map((failure) => readResults(failure));
  const results = read.join('\n\n');

  return ['## Clauses', '', ...listed, '', '## Results', '', results].join('\n');
}

/** Runs the lead's job, in a fork of its conversation about the piece, and decodes what it submitted. */
async function readChoice({ candidate, clauses, model, path, runAgent }: ReadChoiceInput): Promise<Result.Result<ClauseChoice, string>> {
  const submit = buildSubmitTool({ description: 'Submit the clause the results break.', name: SHADOW_CLAUSE_TOOL, schema: ClauseChoice });
  const message = buildMessage({ candidate, clauses });
  const outcome = await runAgent({ conversation: `lead/shadow/${path}`, fork: true, instructions: INSTRUCTIONS, job: 'shadow-clause', message, model, role: 'lead', submit, tools: [] });

  return decodeSubmission({ outcome, schema: ClauseChoice });
}

/**
 * Asks the lead which clause the disagreement breaks, in a fork of its conversation about the piece. The lead sees the
 * clauses and the results, never the body. The candidate is reported against that clause; `none`, an id that is not
 * offered, or a failed job gives no candidate, with the reason.
 */
export async function nameShadowClause(input: ReadChoiceInput): Promise<Result.Result<FoundCandidate, string>> {
  const { candidate, clauses, contract } = input;
  const choice = await readChoice(input);

  if (Result.isFailure(choice)) {
    return Result.fail(`the lead named no clause: ${choice.failure}`);
  }

  const { clause: id, why } = choice.success;
  const clause = clauses.find((each) => each.id === id);

  if (clause === undefined) {
    return Result.fail(`the lead named no clause the results break (${id}): ${why}`);
  }

  return Result.succeed({ ...candidate, clause, contract });
}
