/** Deciding the clauses that are settled by script: run their checks, then have the keeper explain a failure. */
import { Option, Result } from 'effect';
import type { CheckRun, Clause } from '../../protocol/index.mts';
import { buildTailFinding } from './build-tail-finding.mts';
import { type KeeperAnswer, queryKeeper } from './query-keeper.mts';
import { readCheckVerdict } from './read-check-verdict.mts';
import { readReader } from './read-models.mts';
import type { ContractWork, Verdict } from './types.mts';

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
