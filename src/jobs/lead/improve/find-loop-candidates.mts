/** The find step of an `improve` round. */
import { Option, Result } from 'effect';
import { collectCandidates, findShadowCandidates, type FoundCandidate, mergeCandidates, splitReportedFailures } from '../../../lead/index.mts';
import type { CheckRun, Contract, Decision, Keeper } from '../../../protocol/index.mts';
import { type Captured, type Ports, readReadyKeeper } from '../../ports/index.mts';
import { runTraced, type TraceAttributes } from '../../trace/index.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `findLoopCandidates`. `clauses` are the ids of the clauses that passed their exam. */
type FindLoopCandidatesInput = { readonly clauses: readonly string[]; readonly context: LoopContext; readonly contract: Contract };

/** Input of `listScripted`. */
type ListScriptedInput = { readonly clauses: readonly string[]; readonly contract: Contract };

/** Splits the contract's clauses into those settled by script and those checked by reading. */
function splitClauses({ clauses, contract }: ListScriptedInput): Readonly<{ scripted: readonly string[]; unscripted: readonly string[] }> {
  const scripted = clauses.filter((id) => contract.receipt?.clauses[id]?.settled_by === 'script');
  const unscripted = contract.clauses.map((clause) => clause.id).filter((id) => !scripted.includes(id));

  return { scripted, unscripted };
}

/** Input of `readToday`. `clauses` are the ids the keeper reads. */
type ReadTodayInput = { readonly clauses: readonly string[]; readonly context: LoopContext; readonly contract: Contract };

/** The keeper's decisions, and the clauses it reported failing while it read. */
type ReadToday = { readonly decisions: readonly Decision[]; readonly reported: readonly FoundCandidate[] };

const NOTHING_READ = { decisions: [], reported: [] } as const satisfies ReadToday;

/** Input of `captureReading`. */
type CaptureReadingInput = { readonly clauses: readonly string[]; readonly keeper: Keeper; readonly ports: Ports };

/** The keeper's reading of the clauses on today's code, with the events it emitted held back. */
async function captureReading({ clauses, keeper, ports }: CaptureReadingInput): Promise<Captured<readonly Decision[]>> {
  async function checkToday(): Promise<readonly Decision[]> {
    return await keeper.check({ clauses, diff: null, failures: [], tree: { root: ports.root } });
  }

  return await ports.capture({ run: checkToday });
}

/**
 * The keeper's reading of today's code. A failure it reports as a question becomes a candidate, and its other events
 * go out as they are. Nothing without a ready keeper.
 */
async function readToday({ clauses, context, contract }: ReadTodayInput): Promise<ReadToday> {
  const ports = context.state.readPorts(context.ports);
  const keeper = readReadyKeeper({ name: contract.name, ports });

  if (clauses.length === 0 || Option.isNone(keeper)) {
    return NOTHING_READ;
  }

  const read = await captureReading({ clauses, keeper: keeper.value, ports });
  const split = splitReportedFailures({ contract, events: read.events });

  for (const event of split.events) {
    ports.emit(event);
  }

  return { decisions: read.value, reported: split.candidates };
}

/** Input of `runScriptChecks`. */
type RunScriptChecksInput = ReadTodayInput;

/** The listed checks of the clauses settled by script, run on today's code. */
async function runScriptChecks({ clauses, context, contract }: RunScriptChecksInput): Promise<readonly CheckRun[]> {
  if (clauses.length === 0) {
    return [];
  }

  return await context.ports.runChecks({ clauses, contract, tree: { root: context.ports.root } });
}

/** Input of `findShadows`. */
type FindShadowsInput = ReadTodayInput;

const NO_SHADOW_PREFIX = 'no shadow rewrite: ';

type ShadowResult = Awaited<ReturnType<typeof findShadowCandidates>>;

function buildShadowSpanAttributes(result: ShadowResult): TraceAttributes {
  if (result.note.startsWith(NO_SHADOW_PREFIX)) {
    return {
      candidates: result.candidates.length,
      skip_reason: result.note.slice(NO_SHADOW_PREFIX.length),
      skipped: true,
    };
  }

  return { candidates: result.candidates.length, skipped: false };
}

/** The shadow candidates of the contract's piece, traced inside a `shadow` span with skip-reason attributes. */
async function findShadows({ clauses, context, contract }: FindShadowsInput): Promise<readonly FoundCandidate[]> {
  const { lead, ports } = context;

  async function runShadow(): Promise<ShadowResult> {
    return await findShadowCandidates({
      clauses,
      contract,
      model: lead.model,
      read: ports.lead.read,
      root: ports.root,
      runAgent: lead.runAgent,
      runIsolated: ports.runIsolated,
    });
  }

  const found = await runTraced({
    attributes: { clauses: clauses.length, contract: contract.name },
    name: 'shadow',
    readAttributes: buildShadowSpanAttributes,
    run: runShadow,
  });

  ports.emit({ contract: contract.name, event: 'progress', text: found.note });

  return found.candidates;
}

/** Input of `emitHoldingClauses`. */
type EmitHoldingClausesInput = {
  readonly candidates: readonly FoundCandidate[];
  readonly clauses: readonly string[];
  readonly contract: Contract;
  readonly decisions: readonly Decision[];
  readonly emit: Ports['emit'];
  readonly runs: readonly CheckRun[];
  readonly scripted: readonly string[];
};

type DecideHoldingByInput = {
  readonly clauseId: string;
  readonly decisions: readonly Decision[];
  readonly runs: readonly CheckRun[];
  readonly scriptedIds: ReadonlySet<string>;
};

function readHoldingBy({ clauseId, decisions, runs, scriptedIds }: DecideHoldingByInput): Option.Option<'reading' | 'script'> {
  if (scriptedIds.has(clauseId)) {
    const ownRuns = runs.filter((run) => run.clause === clauseId);

    if (ownRuns.length > 0 && ownRuns.every((run) => run.result === 'holds')) {
      return Option.some('script');
    }

    return Option.none();
  }

  const decision = decisions.find((found) => found.clause === clauseId);

  if (decision?.state === 'holds') {
    return Option.some('reading');
  }

  return Option.none();
}

/** Emits `clause(state='holds')` events for exam-passed clauses verified as holding on today's code and not flagged as candidates. */
function emitHoldingClauses({ candidates, clauses, contract, decisions, emit, runs, scripted }: EmitHoldingClausesInput): void {
  const candidateNames = candidates.map((candidate) => candidate.clause.id);
  const candidateIds = new Set(candidateNames);
  const passedIds = new Set(clauses);
  const scriptedIds = new Set(scripted);

  for (const clause of contract.clauses) {
    if (!passedIds.has(clause.id) || candidateIds.has(clause.id)) {
      continue;
    }

    const heldBy = readHoldingBy({ clauseId: clause.id, decisions, runs, scriptedIds });

    if (Option.isSome(heldBy)) {
      emit({ by: heldBy.value, clause: clause.id, contract: contract.name, cost_usd: 0, event: 'clause', findings: [], state: 'holds' });
    }
  }
}

/**
 * Decides every clause on today's code: listed checks for the ones whose exam passed settled by script, the keeper's
 * reading for the rest, since a clause that fails today may well have failed its exam for that reason. Every clause
 * violated today is a candidate, in document order, whether a check or a reading found it, and so is each clause the
 * keeper reported failing as a question during the round. Then the lead's shadow rewrites of the piece add their
 * candidate, when clean versions agree with each other and disagree with the code. Each clause is a candidate once,
 * with the evidence of every source that named it.
 */
async function findAllCandidates({ clauses, context, contract }: FindLoopCandidatesInput): Promise<Result.Result<readonly FoundCandidate[], string>> {
  const current = context.state.readContract(contract);
  const { scripted, unscripted } = splitClauses({ clauses, contract: current });
  const runs = await runScriptChecks({ clauses: scripted, context, contract: current });
  const today = await readToday({ clauses: unscripted, context, contract: current });
  const reported = context.state.takeReported({ contract: current });
  const shadows = await findShadows({ clauses, context, contract: current });
  const found = collectCandidates({ contract: current, decisions: today.decisions, runs });
  const candidates = mergeCandidates({ candidates: [...found, ...reported, ...today.reported, ...shadows] });

  emitHoldingClauses({ candidates, clauses, contract: current, decisions: today.decisions, emit: context.ports.emit, runs, scripted });

  return Result.succeed(candidates);
}

/** Runs `findAllCandidates` inside a traced `find` span. */
export async function findLoopCandidates(input: FindLoopCandidatesInput): Promise<Result.Result<readonly FoundCandidate[], string>> {
  async function runFind(): Promise<Result.Result<readonly FoundCandidate[], string>> {
    return await findAllCandidates(input);
  }

  return await runTraced({
    attributes: { clauses: input.clauses.length, contract: input.contract.name },
    name: 'find',
    run: runFind,
  });
}
