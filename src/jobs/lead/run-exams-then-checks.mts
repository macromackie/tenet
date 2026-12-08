/** Examining clauses, then deciding them on today's code with the receipts their exams left. */
import { Effect } from 'effect';
import type { Event, GateFeedback } from '../../protocol/index.mts';
import { buildVerdict, decideContracts, listClauseEvents } from '../decide/index.mts';
import { applyReceipts, runContractExams } from '../exam/index.mts';
import type { Ports, Selected } from '../ports/index.mts';
import { listStandings } from './list-standings.mts';

/**
 * Input of `runExamsThenChecks`. `selected` is in the order the events should come out, each with a keeper in the
 * ports. `feedback` tells each keeper what failed before it sharpens. `listedFirst` are the clauses that sit the exam on
 * their listed checks before any sharpen.
 */
type RunExamsThenChecksInput = {
  readonly feedback: readonly GateFeedback[];
  readonly listedFirst: readonly Selected[];
  readonly ports: Ports;
  readonly selected: readonly Selected[];
};

/** Input of `reportStale`. `selected` holds the contracts with the receipts their exams left. */
type ReportStaleInput = { readonly ports: Ports; readonly selected: readonly Selected[] };

/** Input of `splitContract`: one contract with the clauses to decide. */
type SplitContractInput = Selected;

/** Input of `leaveReported`. `selected` holds the contracts with the receipts their exams left. */
type LeaveReportedInput = { readonly received: readonly Event[]; readonly selected: readonly Selected[] };

/**
 * The selection without each clause that its exam already reported, cut short or kept from starting, and that has no
 * exam to be decided by. Deciding it would only say `not_examined`, which hides why it has no exam.
 */
function leaveReported({ received, selected }: LeaveReportedInput): readonly Selected[] {
  return selected.map(({ contract, ids }): Selected => {
    const named = received.flatMap((event) => {
      if (event.event !== 'clause' || event.contract !== contract.name) {
        return [];
      }

      return [event.clause];
    });

    const reportedIds = new Set(named);

    return { contract, ids: ids.filter((id) => !reportedIds.has(id) || contract.receipt?.clauses[id]?.exam !== undefined) };
  });
}

/** At most this many contracts have their standings checked concurrently before emitting stale events in order. */
const CONTRACT_CONCURRENCY = 4;

type SplitResult = Readonly<{ events: readonly Event[]; kept: Selected }>;

/**
 * Emits `receipt_stale` for each selected clause whose entry is still not current, as the engine reports it, because
 * an exam cut short left its old entry. Returns the selection without those clauses, which no check of theirs decides.
 */
async function reportStale({ ports, selected }: ReportStaleInput): Promise<readonly Selected[]> {
  async function splitContract({ contract, ids }: SplitContractInput): Promise<SplitResult> {
    const standings = await listStandings({ contract, root: ports.root });
    const stale = standings.filter(({ clause, standing }) => standing === 'receipt_stale' && ids.includes(clause.id)).map(({ clause }) => clause);
    const verdicts = stale.map((clause) => buildVerdict({ by: 'none', clause, reason: 'receipt_stale', state: 'unverified' }));
    const events = listClauseEvents({ clauses: stale, contract, verdicts });
    const kept = { contract, ids: ids.filter((id) => !stale.some((clause) => clause.id === id)) };

    return { events, kept };
  }

  const splitting = Effect.forEach(selected, (item) => Effect.promise(async () => await splitContract(item)), { concurrency: CONTRACT_CONCURRENCY });
  const split = await Effect.runPromise(splitting);

  for (const item of split) {
    for (const event of item.events) {
      ports.emit(event);
    }
  }

  return split.map(({ kept }) => kept);
}

/**
 * Examines the selected clauses with sharpening, so each keeper writes its checks and sits the exam. Then decides the
 * selected clauses on today's code as `check` does, from the receipts the exams emitted. A clause whose entry is still
 * not current is reported `receipt_stale` instead. A clause with no exam whose exam was cut short, or never started,
 * keeps the reason its exam reported, such as `budget`. Returns the contracts with those receipts. Only a sharpening keeper
 * writes, so no other contract's checks change.
 */
export async function runExamsThenChecks({ feedback, listedFirst, ports, selected }: RunExamsThenChecksInput): Promise<readonly Selected[]> {
  const received: Event[] = [];

  function emitRecorded(event: Event): void {
    received.push(event);
    ports.emit(event);
  }

  await runContractExams({ feedback, listedFirst, ports: { ...ports, emit: emitRecorded }, selected, shouldSharpen: true });

  const current = selected.map(({ contract, ids }): Selected => ({ contract: applyReceipts({ contract, events: received }), ids }));
  const unreported = leaveReported({ received, selected: current });
  const decided = await reportStale({ ports, selected: unreported });

  await decideContracts({ ports, selected: decided });

  return current;
}
