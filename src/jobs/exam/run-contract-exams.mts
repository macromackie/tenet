/** The exam pipeline: examining the listed clauses of several contracts. */
import type { Event, GateFeedback } from '../../protocol/index.mts';
import { type Ports, runInOrder, type Selected, type RunItemInput } from '../ports/index.mts';
import { runContractExam } from './run-contract-exam.mts';

/**
 * Input of `runContractExams`. `selected` is in the request's contract order. `feedback` tells a sharpening keeper
 * what failed before the exam, for the clauses it names. `listedFirst` are the clauses that sit the exam on their listed
 * checks before any sharpen.
 */
type RunContractExamsInput = {
  readonly feedback: readonly GateFeedback[];
  readonly listedFirst: readonly Selected[];
  readonly ports: Ports;
  readonly selected: readonly Selected[];
  readonly shouldSharpen: boolean;
};

/**
 * Examines every selected clause and emits a `receipt` event for each one examined. Clauses of one contract are
 * examined at the same time, their model conversations bounded by the one concurrency limit and their checks run one
 * after another, and different contracts in parallel up to the ports' limit. Events come out in the order of the
 * request's contracts, and within a contract in document order. Once the job is cancelled no further clause or model
 * conversation starts. A change to a contract's check files sends its clauses whose entries no longer match them through
 * the gate again.
 */
export async function runContractExams({ feedback, listedFirst, ports, selected, shouldSharpen }: RunContractExamsInput): Promise<void> {
  async function runItem({ item }: RunItemInput<Selected>): Promise<readonly Event[]> {
    const listed = listedFirst.filter((one) => one.contract.name === item.contract.name).flatMap((one) => one.ids);

    return await runContractExam({ contract: item.contract, feedback, ids: item.ids, listedFirst: listed, ports, shouldSharpen });
  }

  await runInOrder({ emit: ports.emit, items: selected, maxParallelItems: ports.maxParallelContracts, runItem });
}
