/** Deciding the clauses that are settled by script: run their checks, then have the keeper explain a failure. */
import { Option, Result } from 'effect';
import type { CheckRun, Clause, Contract, FailedCheck, Finding } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import { buildVerdict } from './build-verdict.mts';
import { type KeeperAnswer, queryKeeper } from './query-keeper.mts';
import { readReader } from './read-models.mts';
import type { ContractWork, Verdict } from './types.mts';

/** How many characters of a check's output a finding or question keeps, from the end. */
const OUTPUT_TAIL_LENGTH = 2_000;

/** Input of `buildTailFinding`. */
type BuildTailFindingInput = { readonly clause: Clause; readonly contract: Contract; readonly run: CheckRun };

/** Builds the finding of a failing check from its own output, or points at the clause heading with the output tail. */
function buildTailFinding({ clause, contract, run }: BuildTailFindingInput): readonly Finding[] {
  if (run.findings.length > 0) {
    return run.findings;
  }

  const label = `the check ${run.run.join(' ')} failed`;
  const observed = run.output.slice(-OUTPUT_TAIL_LENGTH);

  return [{ label, line: clause.line, observed, path: `${contract.dir}/CONTRACT.md` }];
}

/** Input of `convertFailedCheck`. */
type ConvertFailedCheckInput = { readonly run: CheckRun };

/** The failed check as a `clause` event reports it. */
function convertFailedCheck({ run }: ConvertFailedCheckInput): FailedCheck {
  return { exit: run.exit, ms: run.ms, output: run.output, run: run.run };
}

/** Input of `readChanged`. */
type ReadChangedInput = { readonly check: FailedCheck; readonly clause: Clause; readonly run: CheckRun };

/** An observed clause whose check fails may record a fix, so it raises a question and is never `violated`. */
function readChanged({ check, clause, run }: ReadChangedInput): Verdict {
  const text = `The check ${run.run.join(' ')} now fails, so "${clause.sentence}" may no longer describe the code.`;
  const first = run.findings.at(0);
  const finding = Option.fromUndefinedOr(first);
  const detail = run.output.slice(-OUTPUT_TAIL_LENGTH);
  const question = buildQuestion({ clause: clause.id, detail, finding, kind: 'behavior_change', text });

  return buildVerdict({ by: 'script', check, clause, findings: run.findings, question, reason: 'behavior_changed', state: 'unverified' });
}

/** Input of `readCheckVerdict`. `runs` are the clause's own runs, in order: the runner stops at the first that fails. */
type ReadCheckVerdictInput = { readonly clause: Clause; readonly runs: readonly CheckRun[] };

/**
 * All checks pass: `holds`. A check that ended other than with exit 0 or 1: `unverified` with `check_error`. A
 * failing check: `violated`, with no second opinion, except on an observed clause, which raises a question.
 */
function readCheckVerdict({ clause, runs }: ReadCheckVerdictInput): Verdict {
  const last = runs.at(-1);

  if (last === undefined || last.result === 'holds') {
    return buildVerdict({ by: 'script', clause, state: 'holds' });
  }

  const check = convertFailedCheck({ run: last });

  if (last.result === 'error') {
    return buildVerdict({ by: 'script', check, clause, reason: 'check_error', state: 'unverified' });
  }

  if (clause.source.type === 'observed') {
    return readChanged({ check, clause, run: last });
  }

  return buildVerdict({ by: 'script', check, clause, findings: last.findings, state: 'violated' });
}

/** Input of `decideByChecks`. */
type DecideByChecksInput = { readonly clauses: readonly Clause[]; readonly work: ContractWork };

/** A verdict and the runs of its clause. */
type Ran = { readonly runs: readonly CheckRun[]; readonly verdict: Verdict };

/** Input of `explainFailures`. */
type ExplainFailuresInput = { readonly ran: readonly Ran[]; readonly work: ContractWork };

/** Input of `useTail`. */
type UseTailInput = { readonly ran: Ran; readonly work: ContractWork };

/** A failure no keeper explained carries the check's own findings, or the tail of its output. */
function useTail({ ran, work }: UseTailInput): Verdict {
  const { runs, verdict } = ran;
  const last = runs.at(-1);

  if (verdict.state !== 'violated' || last === undefined) {
    return verdict;
  }

  return { ...verdict, findings: buildTailFinding({ clause: verdict.clause, contract: work.contract, run: last }) };
}

/** Input of `readExplained`. */
type ReadExplainedInput = { readonly answer: KeeperAnswer; readonly verdict: Verdict; readonly work: ContractWork };

/** Input of `buildAtFault`. `why` is the keeper's sentence on what is wrong with the check. */
type BuildAtFaultInput = { readonly costUsd: number; readonly verdict: Verdict; readonly why: string; readonly work: ContractWork };

/**
 * A failing check its keeper found at fault: `unverified` with `check_error`, never `holds`, because a reading that
 * no exam passed cannot clear a clause. The keeper's sentence is the finding, at the clause's heading.
 */
function buildAtFault({ costUsd, verdict, why, work }: BuildAtFaultInput): Verdict {
  const finding = { label: why, line: verdict.clause.line, path: `${work.contract.dir}/CONTRACT.md` };

  return { ...verdict, by: 'reading', costUsd, findings: [finding], reason: Option.some('check_error'), state: 'unverified' };
}

/**
 * The verdict of one clause after its keeper explained its failing check. A keeper that answers `unverified` or
 * `holds` found the check at fault. One that answers `violated`, or gave no answer, leaves the clause `violated` with
 * its findings, or the tail finding when it gave none.
 */
function readExplained({ answer, verdict, work }: ReadExplainedInput): Verdict {
  const { costUsd } = answer;
  const decision = answer.decisions.get(verdict.clause.id);

  if (verdict.state !== 'violated') {
    return verdict;
  }

  if (decision !== undefined && decision.state !== 'violated') {
    return buildAtFault({ costUsd, verdict, why: decision.why, work });
  }

  if (decision === undefined || decision.findings.length === 0) {
    return { ...verdict, costUsd };
  }

  return { ...verdict, costUsd, findings: decision.findings };
}

/**
 * When a model and budget are there, wakes the keeper once to decide, for every failing check of the contract,
 * whether the code breaks the sentence or the check is at fault. A keeper that cannot tell answers `violated`.
 */
async function explainFailures({ ran, work }: ExplainFailuresInput): Promise<readonly Verdict[]> {
  const tails = ran.map((one) => useTail({ ran: one, work }));
  const failed = ran.filter((one) => one.verdict.state === 'violated');
  const reader = readReader({ work });

  if (failed.length === 0 || Result.isFailure(reader)) {
    return tails;
  }

  const clauses = failed.map((one) => one.verdict.clause.id);
  const failures = failed.flatMap((one) => one.runs.slice(-1));
  const answer = await queryKeeper({ clauses, failures, reader: reader.success, work });

  return tails.map((verdict) => readExplained({ answer, verdict, work }));
}

/**
 * Runs the listed checks of the clauses, one contract's checks one after another, and gives each clause the verdict
 * of its checks. No model is called for a clause whose checks all pass.
 */
export async function decideByChecks({ clauses, work }: DecideByChecksInput): Promise<readonly Verdict[]> {
  if (clauses.length === 0) {
    return [];
  }

  const ids = clauses.map((clause) => clause.id);
  const runs = await work.ports.runChecks({ clauses: ids, contract: work.contract, tree: { root: work.ports.root } });

  const ran = clauses.map((clause): Ran => {
    const own = runs.filter((run) => run.clause === clause.id);

    return { runs: own, verdict: readCheckVerdict({ clause, runs: own }) };
  });

  return await explainFailures({ ran, work });
}
