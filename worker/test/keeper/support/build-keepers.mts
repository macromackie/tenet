/** Builds keepers over a temporary project, with the replay runtime, a fake sandbox and a fake tree opener. */
import { join } from 'node:path';
import { Option } from 'effect';
import { type AgentRuntime, createAgentRuntime, createLimiter } from '../../../agent/index.mts';
import { createKeepers, type CreateKeepersInput, type OpenedTree, type OpenTreeInput } from '../../../keeper/index.mts';
import type { AgentInput, AgentOutcome, Event, Isolated, IsolatedInput, Keeper } from '../../../protocol/index.mts';
import { buildContract } from './build-contract.mts';
import { type SeenEntries, SeenLog } from './seen-log.mts';
import { writeKeeperRecording } from './write-keeper-recording.mts';
import { type KeeperRecording, writeProject } from './write-recordings.mts';

/** Input of `openKeepers`. */
export type OpenKeepersInput = {
  readonly contracts: readonly string[];
  /** False runs with neither a key nor recordings, so every job fails with `no_model`. */
  readonly isModeled?: boolean;
  readonly maxJobs?: number;
  readonly recordings: readonly KeeperRecording[];
  /** The sandbox's answer to every command. Exit 0 by default. */
  readonly sandboxAnswer?: Isolated;
};

/** Keepers and everything a test looks at. */
export type OpenedKeepers = {
  readonly close: () => Promise<void>;
  readonly keepers: ReadonlyMap<string, Keeper>;
  readonly readSeen: () => SeenEntries;
  readonly root: string;
};

const EXIT_ZERO: Isolated = { ended: 'exit', exit: 0, ms: 1, output: 'ok', truncated: false };

function ignoreCost(): void {
  // The keepers tests replay, so every cost is zero.
}

type OpenRuntimeInput = { readonly isModeled: boolean; readonly replay: string; readonly root: string };

function openRuntime({ isModeled, replay, root }: OpenRuntimeInput): AgentRuntime {
  const folder = Option.some(replay);
  const source = Option.filter(folder, () => isModeled);
  const none = Option.none();
  const stateDirectory = join(root, '.tenet');

  return createAgentRuntime({ baseUrl: 'http://127.0.0.1:1/api/v1', budgetUsd: 1, key: none, onCost: ignoreCost, record: none, replay: source, run: 'run-keepers', stateDirectory });
}

type BuildFakesInput = {
  readonly recordings: readonly KeeperRecording[];
  readonly replay: string;
  readonly runtime: AgentRuntime;
  readonly sandboxAnswer: Isolated;
  readonly seen: SeenLog;
};

type Fakes = Pick<CreateKeepersInput, 'emit' | 'openTree' | 'runAgent' | 'runIsolated'>;

/** The injected ports, each recording what it was given. */
function buildFakes({ recordings, replay, runtime, sandboxAnswer, seen }: BuildFakesInput): Fakes {
  async function close(): Promise<void> {
    const closed = await Promise.resolve('closed');

    seen.recordOpened(closed);
  }

  async function openTree({ tree }: OpenTreeInput): Promise<OpenedTree> {
    seen.recordOpened(tree.root);

    return await Promise.resolve({ close, root: tree.root });
  }

  async function runAgent(job: AgentInput): Promise<AgentOutcome> {
    seen.recordJob(job);
    await writeKeeperRecording({ folder: replay, input: job, recordings });

    return await runtime.runAgent(job);
  }

  async function runIsolated(call: IsolatedInput): Promise<Isolated> {
    seen.recordSandbox(call);

    return await Promise.resolve(sandboxAnswer);
  }

  function emit(event: Event): void {
    seen.recordEvent(event);
  }

  return { emit, openTree, runAgent, runIsolated };
}

/** Opens keepers for `contracts` over a project with `src/<name>.ts`, replaying `recordings`. */
export async function openKeepers({ contracts: names, maxJobs = 16, isModeled = true, recordings, sandboxAnswer = EXIT_ZERO }: OpenKeepersInput): Promise<OpenedKeepers> {
  const { replay, root } = await writeProject({ names });
  const seen = new SeenLog();
  const runtime = openRuntime({ isModeled, replay, root });
  const fakes = buildFakes({ recordings, replay, runtime, sandboxAnswer, seen });
  const contracts = names.map((name) => buildContract({ name }));
  const limiter = createLimiter({ maxJobs });
  const stateDirectory = join(root, '.tenet');
  const keepers = createKeepers({ ...fakes, contracts, limiter, model: 'test/model', root, stateDirectory });

  function readSeen(): SeenEntries {
    return seen.readEntries();
  }

  return { close: runtime.close, keepers, readSeen, root };
}
