/**
 * A live smoke of one keeper, outside the test run: a `check` and an `answer` on a tiny project against a real model,
 * recorded, then replayed with the network turned off. It needs a model endpoint and is never run by `npm test`.
 *
 * Usage: node test/keeper/live-smoke.mts <base url> <model> <budget usd> <report file>. The key is OPENROUTER_API_KEY.
 */
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { Data, Option } from 'effect';
import { type AgentRuntime, type AgentRuntimeInput, createAgentRuntime, createLimiter, readAgentSettings } from '../../agent/index.mts';
import { createKeepers, type OpenedTree, type OpenTreeInput } from '../../keeper/index.mts';
import type { Event, Isolated, Keeper } from '../../protocol/index.mts';
import { buildContract, SeenLog } from './support/index.mts';

const [baseUrl = '', model = '', budget = '0.5', reportFile = ''] = process.argv.slice(2);

const SOURCE = 'export function refund(batch: number[]): number[] {\n  if (batch.length === 0) {\n    return [];\n  }\n\n  return batch.map((amount) => Math.min(amount, 100));\n}\n';

/** The error the smoke raises when replay reaches for the network. */
class SmokeError extends Data.TaggedError('SmokeError')<{ readonly message: string }> {}

const CONTRACT = buildContract({ name: 'refunds' });
const CLAUSES = CONTRACT.clauses.map((clause) => clause.id);

/** Commands are off in the smoke, so nothing the model asks for runs on this machine. */
const NO_SANDBOX: Isolated = { ended: 'spawn', exit: null, ms: 0, output: 'commands are disabled in this smoke; use read instead', truncated: false };

async function refuseCommand(): Promise<Isolated> {
  return await Promise.resolve(NO_SANDBOX);
}

async function closeNothing(): Promise<void> {
  await Promise.resolve();
}

/** Input of `openProject`: the input of the keepers' `OpenTree` port. */
type OpenProjectInput = OpenTreeInput;

async function openProject({ tree }: OpenProjectInput): Promise<OpenedTree> {
  return await Promise.resolve({ close: closeNothing, root: tree.root });
}

function ignoreCost(): void {
  // The smoke reads the spend from the runtime.
}

type ReadRuntimeInputInput = { readonly isReplay: boolean; readonly record: string; readonly root: string };

/** The runtime of one pass: live with recording, or replay from the recording with no key. */
function readRuntimeInput({ record, isReplay, root }: ReadRuntimeInputInput): AgentRuntimeInput {
  const pass = String(isReplay);
  const stateDirectory = join(root, `.tenet-${pass}`);
  const shared = { baseUrl, budgetUsd: Number(budget), onCost: ignoreCost, run: 'smoke', stateDirectory };

  if (isReplay) {
    return { ...shared, key: Option.none(), record: Option.none(), replay: Option.some(record) };
  }

  const settings = readAgentSettings({ env });

  return { ...shared, key: settings.key, record: Option.some(record), replay: Option.none() };
}

type OpenKeeperInput = { readonly events: SeenLog; readonly root: string; readonly runtime: AgentRuntime };

function openKeeper({ events, root, runtime }: OpenKeeperInput): Keeper {
  function emit(event: Event): void {
    events.recordEvent(event);
  }

  const limiter = createLimiter({});
  const stateDirectory = join(root, '.tenet');
  const keepers = createKeepers({ contracts: [CONTRACT], emit, limiter, model, openTree: openProject, root, runAgent: runtime.runAgent, runIsolated: refuseCommand, stateDirectory });
  const keeper = keepers.get('refunds');

  assert.ok(keeper !== undefined);

  return keeper;
}

async function runPass(input: ReadRuntimeInputInput): Promise<unknown> {
  const events = new SeenLog();
  const runtimeInput = readRuntimeInput(input);
  const runtime = createAgentRuntime(runtimeInput);
  const keeper = openKeeper({ events, root: input.root, runtime });
  const started = Date.now();
  const decisions = await keeper.check({ clauses: CLAUSES, diff: null, failures: [], tree: { root: input.root } });
  const answer = await keeper.answer({ from: 'person', question: 'What does refund return for an empty batch?' });

  await runtime.close();

  return { answer, decisions, events: events.readEntries().events, ms: Date.now() - started, requests: runtime.readRequests(), spentUsd: runtime.readSpentUsd() };
}

async function makeTempFolder(): Promise<string> {
  const system = tmpdir();
  const base = join(system, 'tenet-smoke-');

  return await mkdtemp(base);
}

/** A project with one governed file. */
async function writeProject(): Promise<string> {
  const root = await makeTempFolder();

  const sourceFolder = join(root, 'src');
  const file = join(sourceFolder, 'refunds.ts');

  await mkdir(sourceFolder, { recursive: true });
  await writeFile(file, SOURCE, 'utf-8');

  return root;
}

async function refuseFetch(): Promise<never> {
  const refusal = new SmokeError({ message: 'the network was used during replay' });

  return await Promise.reject(refusal);
}

async function runBothPasses(): Promise<void> {
  const root = await writeProject();
  const record = await makeTempFolder();
  const live = await runPass({ isReplay: false, record, root });
  const realFetch = globalThis.fetch;

  // The replay pass must not reach the network; any request fails it.
  globalThis.fetch = refuseFetch;

  try {
    const replayed = await runPass({ isReplay: true, record, root });
    const report = JSON.stringify({ live, record, replayed }, null, 2);

    await writeFile(reportFile, report, 'utf-8');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// oxlint-disable-next-line node/no-top-level-await -- A person runs this script by hand; nothing imports this module.
await runBothPasses();
