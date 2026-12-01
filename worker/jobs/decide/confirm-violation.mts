/** The second reading of a violation that a keeper reported by reading. */
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { AgentFailure, Clause, Decision, SecondReading, Source } from '../../protocol/index.mts';
import { buildQuestion, type CheckQuestionKind } from './build-question.mts';
import { buildVerdict } from './build-verdict.mts';
import type { Reader } from './read-models.mts';
import type { ContractWork, Verdict } from './types.mts';

/** Input of `confirmViolation`. `costUsd` is the clause's share of the keeper's job. */
type ConfirmViolationInput = {
  readonly clause: Clause;
  readonly costUsd: number;
  readonly decision: Decision;
  readonly reader: Reader;
  readonly work: ContractWork;
};

/** Input of `readDisagreement`. */
type ReadDisagreementInput = ConfirmViolationInput & { readonly reading: SecondReading };

/** Input of `readSecond`. */
type ReadSecondInput = ConfirmViolationInput;

/** The second reading, or why there is none, with its cost. */
type Second = { readonly costUsd: number; readonly reading: SecondReading };

/** The failure of a second reader that threw. */
const THREW = { kind: 'provider', message: 'the second reader threw' } as const satisfies AgentFailure;

/** The question an unconfirmed violation raises, by the clause's source. */
const QUESTION_KINDS = {
  derived: 'failing_derived',
  observed: 'disagreement',
  pack: 'disagreement',
  stated: 'disagreement',
} as const satisfies Readonly<Record<Source['type'], CheckQuestionKind>>;

/**
 * A violation the second reader did not confirm stays `unverified` with `disagreement`. A derived clause raises a
 * `failing_derived` question, and any other clause a `disagreement` question.
 */
function readDisagreement({ clause, costUsd, decision, reading }: ReadDisagreementInput): Verdict {
  const text = `The keeper found "${clause.sentence}" violated, and the second reader judged it ${reading.verdict}: ${reading.why}`;
  const first = decision.findings.at(0);
  const finding = Option.fromUndefinedOr(first);
  const kind = QUESTION_KINDS[clause.source.type];
  const question = buildQuestion({ clause: clause.id, detail: decision.why, finding, kind, text });

  return buildVerdict({ by: 'reading', clause, costUsd, findings: decision.findings, question, reason: 'disagreement', state: 'unverified' });
}

/** Asks the examiner for the second reading, with its cost. A failure or a throw confirms nothing, so it reads as `unclear`. */
async function readSecond({ clause, decision, reader, work }: ReadSecondInput): Promise<Second> {
  const input = { clause, contract: work.contract, decision };

  async function runSecond(): Promise<AgentFailure | SecondReading> {
    return await reader.models.examiner.readSecond(input);
  }

  async function settleSecond(): Promise<Result.Result<AgentFailure | SecondReading, Error>> {
    return await settle({ run: runSecond });
  }

  const measured = await work.ports.meter.measure({ run: settleSecond });
  const settled = Result.getOrElse(measured.value, (): AgentFailure => THREW);

  if ('kind' in settled) {
    return { costUsd: measured.costUsd, reading: { verdict: 'unclear', why: settled.message } };
  }

  return { costUsd: measured.costUsd, reading: settled };
}

/**
 * Has the examiner read the same evidence as the second reader. A confirmed bug is `violated` by `second_reader`.
 * Once the budget is spent the clause is `unverified` with `budget`, and no request starts.
 */
export async function confirmViolation(input: ConfirmViolationInput): Promise<Verdict> {
  const { clause, decision, reader } = input;

  if (reader.models.budget.isSpent()) {
    return buildVerdict({ by: 'reading', clause, costUsd: input.costUsd, reason: 'budget', state: 'unverified' });
  }

  const second = await readSecond(input);
  const costUsd = input.costUsd + second.costUsd;

  if (second.reading.verdict === 'bug') {
    return buildVerdict({ by: 'second_reader', clause, costUsd, findings: decision.findings, state: 'violated' });
  }

  return readDisagreement({ ...input, costUsd, reading: second.reading });
}
