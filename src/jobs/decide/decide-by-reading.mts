/** Deciding the clauses that are settled by reading: the keeper reads, and a second reader confirms a violation. */
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { AgentFailure, Clause, Decision, SecondReading, Source } from '../../protocol/index.mts';
import { buildQuestion, type CheckQuestionKind } from './build-question.mts';
import { buildVerdict } from './build-verdict.mts';
import { type KeeperAnswer, queryKeeper } from './query-keeper.mts';
import { type Reader, readReader } from './read-models.mts';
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
async function readSecond({ clause, decision, reader, work }: ConfirmViolationInput): Promise<Second> {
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
async function confirmViolation(input: ConfirmViolationInput): Promise<Verdict> {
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

/** Input of `decideByReading`. */
type DecideByReadingInput = { readonly clauses: readonly Clause[]; readonly work: ContractWork };

/** Input of `readReadingVerdict`. */
type ReadReadingVerdictInput = {
  readonly answer: KeeperAnswer;
  readonly clause: Clause;
  readonly reader: Reader;
  readonly work: ContractWork;
};

/** Input of `readChanged`. */
type ReadChangedInput = { readonly clause: Clause; readonly costUsd: number; readonly decision: Decision };

/** An observed clause the keeper finds violated may record a fix, so it raises a question and is never `violated`. */
function readChanged({ clause, costUsd, decision }: ReadChangedInput): Verdict {
  const first = decision.findings.at(0);
  const finding = Option.fromUndefinedOr(first);
  const text = `"${clause.sentence}" no longer describes the code: ${decision.why}`;
  const question = buildQuestion({ clause: clause.id, detail: decision.why, finding, kind: 'behavior_change', text });

  return buildVerdict({ by: 'reading', clause, costUsd, findings: decision.findings, question, reason: 'behavior_changed', state: 'unverified' });
}

/** The verdict of one clause from the keeper's reading. A clause it gave no verdict on is unverified. */
async function readReadingVerdict({ answer, clause, reader, work }: ReadReadingVerdictInput): Promise<Verdict> {
  const { costUsd } = answer;
  const decision = answer.decisions.get(clause.id);

  if (decision === undefined || decision.state === 'unverified') {
    return buildVerdict({ by: 'none', clause, costUsd, reason: answer.failure, state: 'unverified' });
  }

  if (decision.state === 'holds') {
    return buildVerdict({ by: 'reading', clause, costUsd, findings: decision.findings, state: 'holds' });
  }

  if (clause.source.type === 'observed') {
    return readChanged({ clause, costUsd, decision });
  }

  return await confirmViolation({ clause, costUsd, decision, reader, work });
}

/** Input of `readEach`. */
type ReadEachInput = Omit<ReadReadingVerdictInput, 'clause'> & { readonly clauses: readonly Clause[] };

/** The verdict of each clause in turn. */
async function readEach({ clauses, ...rest }: ReadEachInput): Promise<readonly Verdict[]> {
  const verdicts: Verdict[] = [];

  for (const clause of clauses) {
    // oxlint-disable-next-line no-await-in-loop -- A second reading is a model request, so they run in turn and a spent budget stops the next one.
    const verdict = await readReadingVerdict({ ...rest, clause });

    verdicts.push(verdict);
  }

  return verdicts;
}

/**
 * Asks the keeper once about every clause settled by reading, with the diff of its governed files. Without a model,
 * or once the budget is spent, every such clause is unverified and no request starts.
 */
export async function decideByReading({ clauses, work }: DecideByReadingInput): Promise<readonly Verdict[]> {
  if (clauses.length === 0) {
    return [];
  }

  const reader = readReader({ work });

  if (Result.isFailure(reader)) {
    const reason = reader.failure;

    return clauses.map((clause) => buildVerdict({ by: 'none', clause, reason, state: 'unverified' }));
  }

  const ids = clauses.map((clause) => clause.id);
  const answer = await queryKeeper({ clauses: ids, failures: [], reader: reader.success, work });

  return await readEach({ answer, clauses, reader: reader.success, work });
}
