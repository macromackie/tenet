/** Putting the ports of a job together from the real sandbox, cases, runner and gate, and the given models. */
import { execFile } from 'node:child_process';
import { Effect, Option } from 'effect';
import { createLimiter, createReadTool, createRunTool, type Limiter } from '../../agent/index.mts';
import type { RunClauseChecks, RunClauseChecksInput, RunSuite, RunSuiteInput, SuiteRun } from '../../gate/index.mts';
import type { CheckEntry, CheckRun, Contract, Edit, Emit, Request, RunChecks, RunIsolated, Settings } from '../../protocol/index.mts';
import { createRunChecks, DEFAULT_CONTRACT_CONCURRENCY, runSuite } from '../../runner/index.mts';
import { buildInspectCase } from './build-inspect-case.mts';
import { createTimeBudget } from './create-time-budget.mts';
import { openExamQueue } from './exam-queue/index.mts';
import type { BuildGateInput, Capture, GatePorts, Meter, Models, Ports, ReadDiff, ReadDiffInput } from './types.mts';

/** Up to this many isolated check scripts of one contract run at the same time. */
const SCRIPTS_AT_ONCE = 4;

/** At most this many sandbox check runs execute simultaneously across the whole job. */
const MAX_SANDBOX_RUNS = 12;

/** At most this many heavy fixed-suite runs execute simultaneously across the whole job. */
const MAX_SUITE_RUNS = 2;

/** The output of a check the runner returned no run for. */
const NO_RUN = 'the runner returned no run for this check';

/** The largest diff read, in bytes. A larger one is not given, and the keeper reads the files instead. */
const MAX_DIFF_BYTES = 4_194_304;

type ListOnlyInput = { readonly check: CheckEntry; readonly clause: string; readonly contract: Contract };

/** The contract as it would be with this one check listed for the clause and nothing else. */
function listOnly({ check, clause, contract }: ListOnlyInput): Contract {
  const entry = { checks: [check], sentence: '', settled_by: 'script' } as const;
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const clauses = Object.fromEntries([[clause, entry]]);

  return { ...contract, receipt: { clauses, contract: contract.name, schema: 'tenet.receipt/1' } };
}

/** Input of `buildRunClauseChecks`. */
type BuildRunClauseChecksInput = {
  readonly clause: string;
  readonly contract: Contract;
  readonly globalLane: Limiter;
  readonly lane: Limiter;
  readonly runChecks: RunChecks;
};

/** Builds a `RunClauseChecks` for one clause that runs each check in order within the contract and job concurrency limits. */
function buildRunClauseChecks({ clause, contract, globalLane, lane, runChecks }: BuildRunClauseChecksInput): RunClauseChecks {
  async function runInTurn({ checks, tree }: RunClauseChecksInput): Promise<readonly CheckRun[]> {
    const runs: CheckRun[] = [];

    for (const check of checks) {
      const listed = listOnly({ check, clause, contract });
      // oxlint-disable-next-line no-await-in-loop -- Checks of one clause run in order so the clause stops at its first failure.
      const [run] = await runChecks({ clauses: [clause], contract: listed, tree });
      const missing: CheckRun = { clause, exit: null, findings: [], ms: 0, output: NO_RUN, result: 'error', run: check.run };

      runs.push(run ?? missing);
    }

    return runs;
  }

  return async function runClauseChecks(input: RunClauseChecksInput): Promise<readonly CheckRun[]> {
    async function runBounded(): Promise<readonly CheckRun[]> {
      return await runInTurn(input);
    }

    async function runTask(): Promise<readonly CheckRun[]> {
      return await globalLane.run({ runTask: runBounded });
    }

    return await lane.run({ runTask });
  };
}

/** Input of `buildRunSuite`. */
type BuildRunSuiteInput = {
  readonly contract: Contract;
  readonly globalLane: Limiter;
  readonly isBaselineGreen: (command: string) => Promise<boolean>;
  readonly lane: Limiter;
  readonly root: string;
  readonly runIsolated: RunIsolated;
  readonly settings: Settings;
  readonly suiteLane: Limiter;
};

type RunBoundedSuiteInput = Readonly<{
  command: string;
  contract: Contract;
  edits: readonly Edit[];
  globalLane: Limiter;
  lane: Limiter;
  root: string;
  runIsolated: RunIsolated;
  suiteLane: Limiter;
}>;

async function runBoundedSuite({ command, contract, edits, globalLane, lane, root, runIsolated, suiteLane }: RunBoundedSuiteInput): Promise<SuiteRun> {
  async function runInSandbox(): Promise<SuiteRun> {
    return await runSuite({ edits, root, runIsolated, scope: contract.scope, suite: command });
  }

  async function runInGlobal(): Promise<SuiteRun> {
    return await globalLane.run({ runTask: runInSandbox });
  }

  async function runInSuite(): Promise<SuiteRun> {
    return await suiteLane.run({ runTask: runInGlobal });
  }

  const ended = await lane.run({ runTask: runInSuite });

  return { hasPassed: ended.hasPassed, output: ended.output };
}

/**
 * Builds the fixed suite port when settings name a suite, running in the contract, suite, and global lanes. When the
 * baseline tree already fails the configured suite, rewrite cases are not rejected against a broken baseline.
 */
function buildRunSuite({ contract, globalLane, isBaselineGreen, lane, root, runIsolated, settings, suiteLane }: BuildRunSuiteInput): Option.Option<RunSuite> {
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);

  return Option.map(suite, (command) => async function runFixedSuite({ tree }: RunSuiteInput): Promise<SuiteRun> {
      if (tree.case?.tree !== undefined || !(await isBaselineGreen(command))) {
        return { hasPassed: true, output: '' };
      }

      const edits = tree.case?.edits ?? [];

      return await runBoundedSuite({ command, contract, edits, globalLane, lane, root, runIsolated, suiteLane });
    });
}

type RunGitDiffInput = { readonly base: string; readonly paths: readonly string[]; readonly root: string };

/** Runs `git diff` on some paths. None when git fails, for example when the base is not in the clone. */
async function runGitDiff({ base, paths, root }: RunGitDiffInput): Promise<Option.Option<string>> {
  const argv = ['-C', root, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', base, '--', ...paths];

  const diffed = Effect.callback<Option.Option<string>>((resume) => {
    // oxlint-disable-next-line max-params -- Node fixes the callback's three parameters.
    execFile('git', argv, { encoding: 'utf-8', maxBuffer: MAX_DIFF_BYTES }, (error, stdout) => {
      const text = Option.liftPredicate(stdout, () => error === null);
      const succeeded = Effect.succeed(text);

      resume(succeeded);
    });
  });

  return await Effect.runPromise(diffed);
}

type BuildReadDiffInput = { readonly base: Option.Option<string>; readonly root: string };

/** Builds the `ReadDiff` of a job. With no base there is no diff; an empty governed set has an empty diff. */
function buildReadDiff({ base, root }: BuildReadDiffInput): ReadDiff {
  return async function readDiff({ contract }: ReadDiffInput): Promise<Option.Option<string>> {
    if (Option.isNone(base)) {
      return Option.none();
    }

    if (contract.governed.length === 0) {
      return Option.some('');
    }

    return await runGitDiff({ base: base.value, paths: contract.governed, root });
  };
}

/** Input of `composePorts`. `base` is the commit a keeper's diff starts from, and `runIsolated` the job's sandbox. */
type ComposePortsInput = {
  readonly base: Option.Option<string>;
  readonly capture: Capture;
  readonly emit: Emit;
  readonly meter: Meter;
  readonly models: Option.Option<Models>;
  readonly request: Request;
  readonly runIsolated: RunIsolated;
  readonly signal: AbortSignal;
};

type CreateBuildGateInput = {
  readonly root: string;
  readonly runChecks: RunChecks;
  readonly runIsolated: RunIsolated;
  readonly settings: Settings;
  readonly stateDirectory: string;
};

/** Builds the per-clause gate factory sharing bounded per-contract, suite, and job-wide sandbox lanes. */
function createBuildGate({ root, runChecks, runIsolated, settings, stateDirectory }: CreateBuildGateInput): Ports['buildGate'] {
  const globalLane = createLimiter({ maxJobs: MAX_SANDBOX_RUNS });
  const suiteLane = createLimiter({ maxJobs: MAX_SUITE_RUNS });
  const lanes = new Map<string, Limiter>();
  const baselineRuns = new Map<string, Promise<boolean>>();

  async function hasBaselinePassed(command: string): Promise<boolean> {
    async function hasSandboxSuitePassed(): Promise<boolean> {
      const ended = await runSuite({ root, runIsolated, suite: command });

      return ended.hasPassed;
    }

    async function hasGlobalSuitePassed(): Promise<boolean> {
      return await globalLane.run({ runTask: hasSandboxSuitePassed });
    }

    return await suiteLane.run({ runTask: hasGlobalSuitePassed });
  }

  async function isBaselineGreen(command: string): Promise<boolean> {
    const known = baselineRuns.get(command) ?? hasBaselinePassed(command);

    baselineRuns.set(command, known);

    return await known;
  }

  return function buildGate({ clause, contract }: BuildGateInput): GatePorts {
    const lane = lanes.get(contract.name) ?? createLimiter({ maxJobs: SCRIPTS_AT_ONCE });

    lanes.set(contract.name, lane);

    return {
      inspectCase: buildInspectCase({ contract, root, stateDirectory }),
      runChecks: buildRunClauseChecks({ clause, contract, globalLane, lane, runChecks }),
      runSuite: buildRunSuite({ contract, globalLane, isBaselineGreen, lane, root, runIsolated, settings, suiteLane }),
    };
  };
}

function openTimeWrapUp(settings: Settings): () => boolean {
  const timeLimitSeconds = Option.fromUndefinedOr(settings.time_limit_seconds);

  return createTimeBudget({ timeLimitSeconds }).isWrapUp;
}

/**
 * Composes the ports of a job. Checks, cases, the fixed suite and the lead's `run` tool go through the real sandbox.
 * Gates of one contract share a bounded sandbox lane, while gates of different contracts run in parallel up to the global cap.
 */
export function composePorts({ base, capture, emit, meter, models, request, runIsolated, signal }: ComposePortsInput): Ports {
  const { root, settings, state_dir: stateDirectory } = request;
  const runChecks = createRunChecks({ runIsolated });
  const buildGate = createBuildGate({ root, runChecks, runIsolated, settings, stateDirectory });
  const readDiff = buildReadDiff({ base, root });
  const read = createReadTool({ root, stateDirectory });
  const run = createRunTool({ root, runIsolated, scope: '' });
  const budget = Option.map(models, (found) => found.budget);
  const reserveExams = openExamQueue({ budget, signal });
  const isWrapUp = openTimeWrapUp(settings);

  return { buildGate, capture, emit, isWrapUp, lead: { read, run }, maxParallelContracts: DEFAULT_CONTRACT_CONCURRENCY, meter, models, readDiff, reserveExams, root, runChecks, runIsolated, settings, signal, stateDirectory };
}
