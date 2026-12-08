import { Option, Result } from 'effect';
import type { Emit, Event, RunAgent, Tool } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import { protectStatedClause } from './protect-stated-clause.mts';
import { rewriteClause, type Rewrite } from './rewrite-clause.mts';
import type { FoundCandidate, Judgment, Settlement } from './types.mts';

/** Input of `settleVerdict`. `model`, `read` and `runAgent` serve the lead's rewrite of an intended clause. */
type SettleIntendedInput = {
  readonly candidate: FoundCandidate;
  readonly emit: Emit;
  readonly judgment: Judgment;
  readonly model: string;
  readonly read: Tool;
  readonly runAgent: RunAgent;
};

type Settled = { readonly costUsd: number; readonly events: readonly Event[] };
type RaiseUnclearQuestionInput = { readonly candidate: FoundCandidate; readonly judgment: Judgment };
type ReadQuestionTextInput = Pick<RaiseUnclearQuestionInput, 'candidate'>;
type RaiseFailingDerivedInput = { readonly candidate: FoundCandidate; readonly failure: string; readonly why: string };
type ChangeClauseInput = { readonly candidate: FoundCandidate; readonly rewrite: Rewrite; readonly why: string };

/** The question text: about the clause, or, for a shadow candidate, about the input the rewrites disagree on. */
function readQuestionText({ candidate }: ReadQuestionTextInput): string {
  if (candidate.source === 'shadow') {
    const input = Option.getOrElse(candidate.input, () => 'one input');

    return `Clean rewrites of a piece disagree with the code on ${input}. Is the code wrong?`;
  }

  return `The code fails the clause "${candidate.clause.sentence}" Is that a bug in the code?`;
}

/** Builds the `unclear_bug` question, asked by the examiner, for a candidate the second reader could not decide. */
function raiseUnclearQuestion({ candidate, judgment }: RaiseUnclearQuestionInput): Event {
  const text = readQuestionText({ candidate });

  return buildQuestion({ askedBy: 'examiner', candidate, detail: judgment.reason, intendedLabel: 'intended: the code is right', kind: 'unclear_bug', text });
}

/** Builds the `failing_derived` question, asked by the lead, for a derived clause it could not rewrite. */
function raiseFailingDerived({ candidate, failure, why }: RaiseFailingDerivedInput): Event {
  const text = `The derived clause "${candidate.clause.sentence}" fails on code the second reader finds intended. Is the clause or the code wrong?`;

  return buildQuestion({ askedBy: 'lead', candidate, detail: `${why} The lead could not rewrite it: ${failure}`, intendedLabel: 'the clause is wrong: drop it', kind: 'failing_derived', text });
}

/**
 * Builds the event for an intended observed or derived clause. A rewrite replaces it and keeps its source, so an
 * observed clause stays observed and a derived one keeps its `from`. A drop removes it. When the rewrite failed, an
 * observed clause is dropped and a derived one raises a `failing_derived` question.
 */
function changeClause({ candidate, rewrite, why }: ChangeClauseInput): Event {
  const { id, source } = candidate.clause;
  const { name } = candidate.contract;

  if (Result.isFailure(rewrite.sentence)) {
    if (source.type === 'derived') {
      return raiseFailingDerived({ candidate, failure: rewrite.sentence.failure, why });
    }

    return { change: { drop_clause: { id } }, event: 'contract', name };
  }

  if (Option.isNone(rewrite.sentence.success)) {
    return { change: { drop_clause: { id } }, event: 'contract', name };
  }

  return { change: { replace_clause: { id, sentence: rewrite.sentence.success.value, source } }, event: 'contract', name };
}

/** The events of an intended candidate: none for a shadow, a question for a protected clause, or a change. */
async function settleIntended({ candidate, judgment, ...agent }: SettleIntendedInput): Promise<Settled> {
  if (candidate.source === 'shadow') {
    return { costUsd: 0, events: [] };
  }

  const asked = protectStatedClause({ candidate, judgment });

  if (Option.isSome(asked)) {
    return { costUsd: 0, events: [asked.value] };
  }

  const rewrite = await rewriteClause({ ...agent, candidate, why: judgment.reason });
  const change = changeClause({ candidate, rewrite, why: judgment.reason });

  return { costUsd: rewrite.costUsd, events: [change] };
}

/** The events of a verdict that is not `bug`. */
async function settleNotBug(input: SettleIntendedInput): Promise<Settled> {
  if (input.judgment.verdict === 'unclear') {
    const question = raiseUnclearQuestion(input);

    return { costUsd: 0, events: [question] };
  }

  return await settleIntended(input);
}

/**
 * Turns a verdict into its effects and emits them. A bug goes on to the fix loop and emits nothing. An unclear
 * candidate raises an `unclear_bug` question. An intended one has its observed or derived clause rewritten or dropped
 * by the lead, and raises a question instead for a stated or pack clause. A shadow candidate judged intended changes nothing.
 */
export async function settleVerdict(input: SettleIntendedInput): Promise<Settlement> {
  if (input.judgment.verdict === 'bug') {
    return { costUsd: 0, events: [], shouldFix: true };
  }

  const { costUsd, events } = await settleNotBug(input);

  for (const event of events) {
    input.emit(event);
  }

  return { costUsd, events, shouldFix: false };
}
