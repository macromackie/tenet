import { Option } from 'effect';
import type { Emit, Event, RunAgent, Tool } from '../../protocol/index.mts';
import { changeClause } from './change-clause.mts';
import { protectStatedClause } from './protect-stated-clause.mts';
import { raiseUnclearQuestion } from './raise-unclear-question.mts';
import { rewriteClause } from './rewrite-clause.mts';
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
