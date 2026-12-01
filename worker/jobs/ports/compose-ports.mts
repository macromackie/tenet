/** Putting the ports of a job together from the real sandbox, cases, runner and gate, and the given models. */
import { Option } from 'effect';
import { createLimiter, createReadTool, createRunTool, type Limiter } from '../../agent/index.mts';
import type { Emit, Request, RunIsolated } from '../../protocol/index.mts';
import { createRunChecks, DEFAULT_CONTRACT_CONCURRENCY } from '../../runner/index.mts';
import { buildInspectCase } from './build-inspect-case.mts';
import { buildRunClauseChecks } from './build-run-clause-checks.mts';
import { buildRunSuite } from './build-run-suite.mts';
import { openExamQueue } from './exam-queue/index.mts';
import { buildReadDiff } from './read-diff.mts';
import type { Capture, GatePorts, BuildGateInput, Meter, Models, Ports } from './types.mts';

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

/** A contract's lane runs one of its scripts at a time. */
const SCRIPTS_AT_ONCE = 1;

/**
 * Composes the ports of a job. Checks, cases, the fixed suite and the lead's `run` tool go through the real sandbox.
 * Every gate of one contract shares one lane, so the contract's checks and suite runs go one after another in the order
 * they were asked for, while gates of different contracts run in parallel. The keepers and the examiner are whatever
 * `models` holds, so a test can pass fakes and a job passes the real ones. Every clause exam of the job takes its place
 * in one queue, which the budget of `models` admits.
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
