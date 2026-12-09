/** The script-sharpening loop of one clause: examine candidate scripts and sharpen on feedback up to two more rounds. */
import { Option } from 'effect';
import { type Examined, hashCandidateChecks, runScriptExam, type ScriptExam } from '../../gate/index.mts';
import { type CheckEntry, type Contract, type Event, type GateFeedback, type ProposedCheck, SHARED_LIB_PREFIX } from '../../protocol/index.mts';
import { removeUnneededChecks } from './remove-unneeded-checks.mts';
import { type Sharpened, requestChecks } from './request-checks.mts';
import { runTraced } from '../trace/index.mts';
import type { ClauseWork, ScreenedClause } from './types.mts';

/** How many more times the keeper may sharpen scripts on the gate's feedback after a failed script exam. */
const EXTRA_ROUNDS = 2;

/** Input of `runScriptGate`. */
type RunScriptGateInput = {
  readonly checks: readonly CheckEntry[];
  readonly screened: ScreenedClause;
  readonly work: ClauseWork;
};

/** Runs only the candidate checks on already-screened cases, with no reading calls. */
async function runScriptGate({ checks, screened, work }: RunScriptGateInput): Promise<ScriptExam> {
  const { clause, contract, gate, ports } = work;

  async function runScripts(): Promise<ScriptExam> {
    return await runScriptExam({
      casesHash: screened.casesHash,
      checks,
      clause: clause.id,
      contract,
      models: ports.settings.models,
      root: ports.root,
      runChecks: gate.runChecks,
      screened: screened.screened,
      sentence: screened.sentence,
    });
  }

  return await runTraced({
    attributes: { checks: checks.length, clause: clause.id, contract: contract.name },
    name: 'exam_script',
    run: runScripts,
  });
}

/** Input of `runScriptRounds`. */
type RunScriptRoundsInput = {
  readonly checks: readonly CheckEntry[];
  readonly events: readonly Event[];
  readonly existingPaths: ReadonlySet<string>;
  readonly isListedFirst: boolean;
  readonly proposed: readonly ProposedCheck[];
  readonly round: number;
  readonly screened: ScreenedClause;
  readonly shouldSharpen: boolean;
  readonly work: ClauseWork;
};

/** The last script exam of a clause and the events of every sharpen round. */
type ScriptRounds = { readonly events: readonly Event[]; readonly script: ScriptExam };

/** Input of `deduplicateByRun`. */
type DeduplicateByRunInput<Item extends { readonly run: readonly string[] }> = { readonly items: readonly Item[] };

/** Keeps the latest entry per serialized `run` command so in-place check revisions never duplicate runs or entries. */
function deduplicateByRun<Item extends { readonly run: readonly string[] }>({ items }: DeduplicateByRunInput<Item>): readonly Item[] {
  const uniqueItems = new Map<string, Item>();

  for (const item of items) {
    const key = JSON.stringify(item.run);

    uniqueItems.set(key, item);
  }

  return [...uniqueItems.values()];
}

/** Input of `isScriptFinal`. */
type IsScriptFinalInput = Pick<RunScriptRoundsInput, 'checks' | 'isListedFirst' | 'round' | 'shouldSharpen' | 'work'> & { readonly examined: Examined };

/**
 * Script sharpening ends when scripts settled the clause, gave no feedback, cannot sharpen again, were declined on the
 * first sharpen with no existing checks, or the job was cancelled.
 */
function isScriptFinal({ checks, examined, isListedFirst, round, shouldSharpen, work }: IsScriptFinalInput): boolean {
  const isPassed = examined.entry.settled_by === 'script' || examined.feedback.length === 0;
  const isDeclined = round === 0 && !isListedFirst && checks.length === 0;
  const isOver = round >= EXTRA_ROUNDS || work.ports.signal.aborted || Option.isSome(examined.cut);

  if (isPassed || isDeclined) {
    return true;
  }

  return isOver || !shouldSharpen;
}

/** Input of `readNeededPaths`. `checks` are the checks the next round examines. */
type ReadNeededPathsInput = {
  readonly checks: readonly CheckEntry[];
  readonly contract: Contract;
  readonly events: readonly Event[];
  readonly proposed: readonly ProposedCheck[];
  readonly root: string;
};

type ListWrittenLibPathsInput = Readonly<{
  contract: Contract;
  events: readonly Event[];
}>;

function listWrittenLibPaths({ contract, events }: ListWrittenLibPathsInput): readonly string[] {
  const libPrefix = `${contract.dir}/assets/${SHARED_LIB_PREFIX}`;

  return events.flatMap((event) => {
    if (event.event !== 'wrote' || !event.path.startsWith(libPrefix)) {
      return [];
    }

    return [event.path.slice(`${contract.dir}/assets/`.length)];
  });
}

/**
 * The paths under `assets/` that the next round's checks need: every file declared or referenced by each surviving or
 * newly proposed check (including sibling helpers discovered via `hashCandidateChecks`) plus any shared `checks/lib/`
 * helpers so `removeUnneededChecks` never deletes helpers between rounds.
 */
async function readNeededPaths({ checks, contract, events, proposed, root }: ReadNeededPathsInput): Promise<ReadonlySet<string>> {
  const examinedRuns = checks.map((check) => JSON.stringify(check.run));
  const runs = new Set(examinedRuns);

  const kept = proposed.filter((check) => {
    const key = JSON.stringify(check.run);

    return runs.has(key);
  });

  const declared = kept.flatMap((check) => check.files);
  const hashed = await hashCandidateChecks({ checks, contract, root });
  const scoped = hashed.flatMap((check) => Object.keys(check.files));
  const sharedLib = listWrittenLibPaths({ contract, events });

  return new Set([...declared, ...scoped, ...sharedLib]);
}

/** Input of `requestNextRound`. */
type RequestNextRoundInput = { readonly held: readonly Event[]; readonly input: RunScriptRoundsInput; readonly script: ScriptExam };

/** Examines scripts, and while they fail with feedback lets the keeper sharpen up to `EXTRA_ROUNDS` more times. */
export async function runScriptRounds(input: RunScriptRoundsInput): Promise<ScriptRounds> {
  const checks = deduplicateByRun({ items: input.checks });
  const { screened, work } = input;

  async function runOneScriptGate(): Promise<ScriptExam> {
    return await runScriptGate({ checks, screened, work });
  }

  const gated = await work.ports.capture({ run: runOneScriptGate });

  // oxlint-disable-next-line no-use-before-define -- The rounds recurse through the sharpen that follows each script exam.
  return await requestNextRound({ held: gated.events, input: { ...input, checks }, script: gated.value });
}

/** Input of `runNextRound`. */
type RunNextRoundInput = { readonly events: readonly Event[]; readonly examined: Examined; readonly input: RunScriptRoundsInput; readonly sharpened: Sharpened };

/**
 * Examines the surviving checks again with the keeper's new ones. The files of a check that failed and that no check of
 * the next round needs are removed first, so the next exam's entry never names them.
 */
async function runNextRound({ events, examined, input, sharpened }: RunNextRoundInput): Promise<ScriptRounds> {
  const { work } = input;
  const checks = deduplicateByRun({ items: [...examined.entry.checks, ...sharpened.checks] });
  const proposed = deduplicateByRun({ items: [...input.proposed, ...sharpened.proposed] });
  const neededPaths = await readNeededPaths({ checks, contract: work.contract, events, proposed, root: work.ports.root });
  const kept = await removeUnneededChecks({ contract: work.contract, events, existingPaths: input.existingPaths, neededPaths, root: work.ports.root });

  return await runScriptRounds({ ...input, checks, events: kept, proposed, round: input.round + 1 });
}

type EnrichFeedbackInput = {
  readonly diagnostics: Option.Option<Readonly<Record<string, string>>>;
  readonly feedback: readonly GateFeedback[];
};

/** Attaches blind-preserving sanitized error classes to exam feedback entries that ended `unverified`. */
function attachErrorDiagnostics({ diagnostics, feedback }: EnrichFeedbackInput): readonly GateFeedback[] {
  if (Option.isNone(diagnostics)) {
    return feedback;
  }

  const byCase = diagnostics.value;

  return feedback.map((entry) => {
    if (entry.why !== undefined || !entry.got.includes('unverified')) {
      return entry;
    }

    const reason = byCase[entry.case];

    if (reason === undefined) {
      return entry;
    }

    return { ...entry, why: reason };
  });
}

/** Ends script sharpening, or lets the keeper sharpen on its feedback and re-examines scripts. */
async function requestNextRound({ held, input, script }: RequestNextRoundInput): Promise<ScriptRounds> {
  const { checks, isListedFirst, round, shouldSharpen, work } = input;
  const events = [...input.events, ...held];
  const { examined } = script;

  if (isScriptFinal({ checks, examined, isListedFirst, round, shouldSharpen, work })) {
    return { events, script };
  }

  async function requestMore(): Promise<Sharpened> {
    const diagnostics = Option.fromUndefinedOr(script.diagnostics);
    const enrichedFeedback = attachErrorDiagnostics({ diagnostics, feedback: examined.feedback });

    return await requestChecks({ feedback: enrichedFeedback, work });
  }

  const sharpened = await work.ports.capture({ run: requestMore });

  if (sharpened.value.checks.length === 0) {
    return { events: [...events, ...sharpened.events], script };
  }

  return await runNextRound({ events: [...events, ...sharpened.events], examined, input, sharpened: sharpened.value });
}
