/** Putting the ports of a job together from the real sandbox, cases, runner and gate, and the given models. */
import { execFile } from 'node:child_process';
import { Effect, Option } from 'effect';
import { createLimiter, createReadTool, createRunTool, type Limiter } from '../../agent/index.mts';
import type { RunClauseChecks, RunClauseChecksInput, RunSuite, RunSuiteInput, SuiteRun } from '../../gate/index.mts';
import type { CheckEntry, CheckRun, Contract, Emit, Request, RunChecks, RunIsolated, Settings } from '../../protocol/index.mts';
import { createRunChecks, DEFAULT_CONTRACT_CONCURRENCY, runSuite } from '../../runner/index.mts';
import { buildInspectCase } from './build-inspect-case.mts';
import { openExamQueue } from './exam-queue/index.mts';
import type { BuildGateInput, Capture, GatePorts, Meter, Models, Ports, ReadDiff, ReadDiffInput } from './types.mts';

/** A contract's lane runs one of its scripts at a time. */
const SCRIPTS_AT_ONCE = 1;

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
  readonly lane: Limiter;
  readonly runChecks: RunChecks;
};

/** Builds a `RunClauseChecks` for one clause that runs each check on its own in the contract's lane. */
function buildRunClauseChecks({ clause, contract, lane, runChecks }: BuildRunClauseChecksInput): RunClauseChecks {
  async function runInTurn({ checks, tree }: RunClauseChecksInput): Promise<readonly CheckRun[]> {
    const runs: CheckRun[] = [];

    for (const check of checks) {
      const listed = listOnly({ check, clause, contract });
      // oxlint-disable-next-line no-await-in-loop -- Checks of one contract run one after another, so one contract never holds more than one sandbox at a time.
      const [run] = await runChecks({ clauses: [clause], contract: listed, tree });
      const missing: CheckRun = { clause, exit: null, findings: [], ms: 0, output: NO_RUN, result: 'error', run: check.run };

      runs.push(run ?? missing);
    }

    return runs;
  }

  return async function runClauseChecks(input: RunClauseChecksInput): Promise<readonly CheckRun[]> {
    async function runTask(): Promise<readonly CheckRun[]> {
      return await runInTurn(input);
    }

    return await lane.run({ runTask });
  };
}

/** Input of `buildRunSuite`. */
type BuildRunSuiteInput = {
  readonly contract: Contract;
  readonly lane: Limiter;
  readonly root: string;
  readonly runIsolated: RunIsolated;
  readonly settings: Settings;
};

/** Builds the fixed suite port when settings name a suite, running in the contract's lane. */
function buildRunSuite({ contract, lane, root, runIsolated, settings }: BuildRunSuiteInput): Option.Option<RunSuite> {
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);

  return Option.map(suite, (command) => async function runFixedSuite({ tree }: RunSuiteInput): Promise<SuiteRun> {
      if (tree.case?.tree !== undefined) {
        return { hasPassed: true, output: '' };
      }

      const edits = tree.case?.edits ?? [];

      async function runInTurn(): Promise<SuiteRun> {
        return await runSuite({ edits, root, runIsolated, scope: contract.scope, suite: command });
      }

      const ended = await lane.run({ runTask: runInTurn });

      return { hasPassed: ended.hasPassed, output: ended.output };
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

/**
 * Composes the ports of a job. Checks, cases, the fixed suite and the lead's `run` tool go through the real sandbox.
 * Every gate of one contract shares one lane, while gates of different contracts run in parallel.
 */
export function composePorts({ base, capture, emit, meter, models, request, runIsolated, signal }: ComposePortsInput): Ports {
  const { root, settings, state_dir: stateDirectory } = request;
  const lanes = new Map<string, Limiter>();
  const runChecks = createRunChecks({ runIsolated });

  function buildGate({ clause, contract }: BuildGateInput): GatePorts {
    const lane = lanes.get(contract.name) ?? createLimiter({ maxJobs: SCRIPTS_AT_ONCE });

    lanes.set(contract.name, lane);

    return {
      inspectCase: buildInspectCase({ contract, root, stateDirectory }),
      runChecks: buildRunClauseChecks({ clause, contract, lane, runChecks }),
      runSuite: buildRunSuite({ contract, lane, root, runIsolated, settings }),
    };
  }

  const readDiff = buildReadDiff({ base, root });
  const read = createReadTool({ root, stateDirectory });
  const run = createRunTool({ root, runIsolated, scope: '' });
  const budget = Option.map(models, (found) => found.budget);
  const reserveExams = openExamQueue({ budget, signal });

  return { buildGate, capture, emit, lead: { read, run }, maxParallelContracts: DEFAULT_CONTRACT_CONCURRENCY, meter, models, readDiff, reserveExams, root, runChecks, runIsolated, settings, signal, stateDirectory };
}
