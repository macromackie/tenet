/** The exam pipeline of one contract: its listed clauses, then every clause a change to its check files left stale. */
import { readAssetHashes, readContractPath } from '../../cases/index.mts';
import type { Contract, Event, GateFeedback } from '../../protocol/index.mts';
import type { Ports } from '../ports/index.mts';
import { runExamsTogether } from './run-exams-together.mts';
import { runRewrittenExam } from './run-rewritten-exam.mts';

/**
 * Input of `runContractExam`. `ids` are the clause ids the payload lists, `feedback` what failed before the exam, and
 * `listedFirst` the clause ids that sit the exam on their listed checks before any sharpen.
 */
type RunContractExamInput = {
  readonly contract: Contract;
  readonly feedback: readonly GateFeedback[];
  readonly ids: readonly string[];
  readonly listedFirst: readonly string[];
  readonly ports: Ports;
  readonly shouldSharpen: boolean;
};

/**
 * Takes the listed clauses' places in the job's queue of clause exams in document order, before anything else, so a
 * contract earlier in the request is ahead of the later ones. Then examines the clauses at the same time, each once the
 * queue admits it, and reports their events in document order. Every entry that lists
 * checks records every file under `assets/checks/`, so once the exams end, every clause whose newest entry no longer
 * matches those files is examined again, without sharpening.
 */
export async function runContractExam({ contract, feedback, ids, listedFirst, ports, shouldSharpen }: RunContractExamInput): Promise<readonly Event[]> {
  const listed = contract.clauses.filter((clause) => ids.includes(clause.id));
  const places = ports.reserveExams({ clauses: listed });
  const assets = readContractPath({ contract, path: 'assets', root: ports.root });
  const previousHashes = await readAssetHashes({ assets, folders: ['checks'] });
  const existing = previousHashes.keys();
  const existingPaths = new Set(existing);
  const examined = await runExamsTogether({ contract, existingPaths, feedback, listedFirst, places, ports, shouldSharpen });
  const events = examined.flatMap((exam) => exam.events);
  const again = await runRewrittenExam({ contract, events, ports, previousHashes });

  return [...events, ...again];
}
