/** Deciding the clauses that are settled by reading: the keeper reads, and a second reader confirms a violation. */
import { Option, Result } from 'effect';
import type { Clause, Decision } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import { buildVerdict } from './build-verdict.mts';
import { confirmViolation } from './confirm-violation.mts';
import { queryKeeper, type KeeperAnswer } from './query-keeper.mts';
import { type Reader, readReader } from './read-models.mts';
import type { ContractWork, Verdict } from './types.mts';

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
