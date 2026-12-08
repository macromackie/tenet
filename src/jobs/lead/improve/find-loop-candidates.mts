/** The find step of an `improve` round. */
import { Option, Result } from 'effect';
import { collectCandidates, findShadowCandidates, type FoundCandidate, mergeCandidates, splitReportedFailures } from '../../../lead/index.mts';
import type { CheckRun, Contract, Decision, Keeper } from '../../../protocol/index.mts';
import { type Captured, type Ports, readReadyKeeper } from '../../ports/index.mts';
import { runTraced } from '../../trace/index.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `findLoopCandidates`. `clauses` are the ids of the clauses that passed their exam. */
type FindLoopCandidatesInput = { readonly clauses: readonly string[]; readonly context: LoopContext; readonly contract: Contract };

/** Input of `listScripted`. */
type ListScriptedInput = { readonly clauses: readonly string[]; readonly contract: Contract };

/** The ids among the passed `clauses` that the contract's receipt settles by script. */
function listScripted({ clauses, contract }: ListScriptedInput): readonly string[] {
  return clauses.filter((id) => contract.receipt?.clauses[id]?.settled_by === 'script');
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

/** The shadow candidates of the contract's piece, with a `progress` event that says what the shadows did. */
async function findShadows({ clauses, context, contract }: FindShadowsInput): Promise<readonly FoundCandidate[]> {
  const { lead, ports } = context;
  const found = await findShadowCandidates({ clauses, contract, model: lead.model, read: ports.lead.read, root: ports.root, runAgent: lead.runAgent, runIsolated: ports.runIsolated });

  ports.emit({ contract: contract.name, event: 'progress', text: found.note });

  return found.candidates;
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
  const scripted = listScripted({ clauses, contract: current });
  const unscripted = current.clauses.map((clause) => clause.id).filter((id) => !scripted.includes(id));
  const runs = await runScriptChecks({ clauses: scripted, context, contract: current });
  const today = await readToday({ clauses: unscripted, context, contract: current });
  const found = collectCandidates({ contract: current, decisions: today.decisions, runs });
  const reported = [...context.state.takeReported({ contract: current }), ...today.reported];
  const shadows = await findShadows({ clauses, context, contract: current });
  const candidates = mergeCandidates({ candidates: [...found, ...reported, ...shadows] });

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
