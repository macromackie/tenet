/** The exams of a scan: repairing the listed checks that cannot be trusted on the code as it is, then examining. */
import { Effect, Option } from 'effect';
import { hashBytes } from '../../cases/index.mts';
import type { Contract, Event, GateFeedback, State } from '../../protocol/index.mts';
import { listClauseEvents, readContractVerdicts, type Verdict } from '../decide/index.mts';
import { applyReceipts } from '../exam/index.mts';
import { type Ports, runInOrder, type RunItemInput, type Selected } from '../ports/index.mts';
import { listStandings } from './list-standings.mts';
import { runExamsThenChecks } from './run-exams-then-checks.mts';
import { selectExams } from './select-exams.mts';

/** Input of `listExamined`. */
type ListExaminedInput = { readonly contract: Contract; readonly root: string };

/** The contract with the clauses whose exam passed and is current, and whose entry is settled by script, in document order. */
async function listExamined({ contract, root }: ListExaminedInput): Promise<Selected> {
  const standings = await listStandings({ contract, root });
  const settled = standings.filter(({ clause, standing }) => standing === 'passed' && contract.receipt?.clauses[clause.id]?.settled_by === 'script');

  return { contract, ids: settled.map(({ clause }) => clause.id) };
}

/** Input of `repairChecks`. `contracts` are the contracts on disk the scan covers, none of them owned by a pack. */
type RepairChecksInput = { readonly contracts: readonly Contract[]; readonly ports: Ports };

/** Input of `repairThenExamine`. `created` are the contracts the scan drafted. */
type RepairThenExamineInput = RepairChecksInput & { readonly created: readonly Contract[] };

/** The contracts with the entries of untrusted checks dropped, and what the keeper is told about each. */
type Repaired = { readonly contracts: readonly Contract[]; readonly feedback: readonly GateFeedback[] };

/** At most this many contracts have their checked clauses listed concurrently. */
const CONTRACT_CONCURRENCY = 8;

/** The name the feedback gives the code as it is, the case every exam has that must hold. */
const AS_IS = 'as-is';

/** How many characters of an erroring check's output the keeper is told, from the end. */
const WHY_LENGTH = 2_000;

/** Input of `isUntrusted`. */
type IsUntrustedInput = { readonly verdict: Verdict };

/** A check that ended with an error, or that exited 1 and its keeper found at fault. */
function isUntrusted({ verdict }: IsUntrustedInput): boolean {
  return Option.exists(verdict.reason, (reason) => reason === 'check_error');
}

/** What the check answered: `violated` for one its keeper found at fault, and none for one that ended with an error. */
function readAnswer({ verdict }: IsUntrustedInput): State {
  if (verdict.by === 'reading') {
    return 'violated';
  }

  return 'unverified';
}

/** Why the check failed on the code as it is: the keeper's own sentence for one at fault, the tail of its output for an error. */
function readWhy({ verdict }: IsUntrustedInput): string {
  if (verdict.by === 'reading') {
    return verdict.findings.map((finding) => finding.label).join(' ');
  }

  const output = Option.map(verdict.check, (check) => check.output.slice(-WHY_LENGTH).trimEnd());

  return Option.getOrElse(output, () => '');
}

/**
 * The failure in the form the gate tells it: the code as it is, a case that must hold, the answer the check gave, and
 * why it failed there. That case hides nothing, so it alone carries why.
 */
function buildFeedback({ verdict }: IsUntrustedInput): GateFeedback {
  return { case: AS_IS, clause: verdict.clause.id, got: [readAnswer({ verdict })], kind: 'good', why: readWhy({ verdict }) };
}

/** Input of `buildDrop`. */
type BuildDropInput = IsUntrustedInput & { readonly contract: Contract };

/** The clause's entry without an exam or checks, so the clause counts as not examined. */
function buildDrop({ contract, verdict }: BuildDropInput): Event {
  const bytes = Buffer.from(verdict.clause.sentence, 'utf-8');
  const sentence = hashBytes({ bytes });

  return { clause: verdict.clause.id, contract: contract.name, entry: { checks: [], sentence, settled_by: 'none' }, event: 'receipt' };
}

/**
 * Runs the listed checks of every clause a current, passed exam settles by script, as `check` does, waking the keeper
 * once per contract to explain the checks that exited 1. A clause whose check cannot be trusted has its receipt entry
 * dropped, and the keeper's feedback says why. Every other clause is reported as `check` reports it. No model is
 * called for a contract whose checks all pass.
 */
async function repairChecks({ contracts, ports }: RepairChecksInput): Promise<Repaired> {
  const recorded: Event[] = [];
  const feedback: GateFeedback[] = [];

  async function runItem({ item }: RunItemInput<Selected>): Promise<readonly Event[]> {
    const decided = await readContractVerdicts({ contract: item.contract, ids: item.ids, ports });
    const untrusted = decided.value.filter((verdict) => isUntrusted({ verdict }));
    const trusted = decided.value.filter((verdict) => !isUntrusted({ verdict }));
    const drops = untrusted.map((verdict) => buildDrop({ contract: item.contract, verdict }));
    const reported = listClauseEvents({ clauses: item.contract.clauses, contract: item.contract, verdicts: trusted });
    const told = untrusted.map((verdict) => buildFeedback({ verdict }));

    feedback.push(...told);
    recorded.push(...drops);

    return [...decided.events, ...drops, ...reported];
  }

  const listing = Effect.forEach(contracts, (contract) => Effect.promise(async () => await listExamined({ contract, root: ports.root })), { concurrency: CONTRACT_CONCURRENCY });
  const examined = await Effect.runPromise(listing);
  const items = examined.filter(({ ids }) => ids.length > 0 && !ports.signal.aborted);

  await runInOrder({ emit: ports.emit, items, maxParallelItems: ports.maxParallelContracts, runItem });

  return { contracts: contracts.map((contract) => applyReceipts({ contract, events: recorded })), feedback };
}

/**
 * Repairs the untrusted checks of `contracts`, then examines with sharpening every clause of them and of `created`
 * that has no current, passed exam, which includes each clause whose entry was dropped, and decides those clauses on
 * today's code. A keeper sharpening a repaired clause is told which check failed on the code as it is and why, and one
 * sharpening a failed exam is told the failure its receipt names. A clause whose entry is only stale sits the exam on
 * its listed checks before any sharpen.
 */
export async function repairThenExamine({ contracts, created, ports }: RepairThenExamineInput): Promise<void> {
  const repaired = await repairChecks({ contracts, ports });
  const exams = await selectExams({ contracts: [...repaired.contracts, ...created], root: ports.root });

  await runExamsThenChecks({ feedback: [...repaired.feedback, ...exams.feedback], listedFirst: exams.listedFirst, ports, selected: exams.selected });
}
