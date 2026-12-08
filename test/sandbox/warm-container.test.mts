/** Tests of the warm container pool: reuse, per-run isolation, governed files updates, timeout removal, and close cleanup. */
import { strict as assert } from 'node:assert';
import { readFile, realpath } from 'node:fs/promises';
import { env } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { DEFAULT_STATE_DIRECTORY } from 'tenet/cases';
import { createRunIsolated, createWarmContainerPool } from 'tenet/sandbox';
import { hasImage } from './has-image.mts';
import { listContainersAt } from './list-containers-at.mts';
import { makeProject } from './make-project.mts';

const CANDIDATE_IMAGES = ['alpine:3.20', 'ubuntu:22.04'] as const;
const SHORT_WALL_MS = 2_000;
const FIRST_SCRIPT = 'cat /etc/hostname; echo dirty > a.txt; echo tmpdirty > /tmp/leak; cat "$TENET_FILES"; (echo x > "$TENET_FILES" && echo WRITABLE || echo READONLY) 2>/dev/null';
const SECOND_SCRIPT = 'cat /etc/hostname; cat a.txt; test ! -e /tmp/leak && echo CLEAN_TMP; cat "$TENET_FILES"';
const PINNED_FIRST_SCRIPT = 'cat node_modules/pkg/index.js; (echo bad > node_modules/pkg/index.js && echo WRITABLE || echo RO_NM) 2>/dev/null; echo cached > node_modules/.cache/item';
const PINNED_SECOND_SCRIPT = 'cat node_modules/pkg/index.js; test ! -e node_modules/.cache/item && echo CLEAN_CACHE';

async function readAvailableImage(context: TestContext): Promise<Option.Option<string>> {
  for (const image of CANDIDATE_IMAGES) {
    // oxlint-disable-next-line no-await-in-loop -- Probes stop at the first locally available image.
    if (await hasImage({ image })) {
      return Option.some(image);
    }
  }

  context.skip('docker or a test container image is not available');

  return Option.none();
}

type OpenWarmRunnerInput = Readonly<{ context: TestContext; image: string }>;
type IsolatedResult = Awaited<ReturnType<ReturnType<typeof createRunIsolated>>>;

function openWarmRunner({ context, image }: OpenWarmRunnerInput): Readonly<{ close: () => Promise<void>; runIsolated: ReturnType<typeof createRunIsolated> }> {
  env['TENET_SANDBOX'] = 'container';
  env['TENET_SANDBOX_IMAGE'] = image;

  const controller = new AbortController();
  const pool = createWarmContainerPool({ signal: controller.signal });
  const runIsolated = createRunIsolated({ pool, signal: controller.signal, stateDirectory: DEFAULT_STATE_DIRECTORY, view: 'copy' });

  async function close(): Promise<void> {
    controller.abort();
    await pool.close();
  }

  context.after(async () => {
    await close();
    Reflect.deleteProperty(env, 'TENET_SANDBOX');
    Reflect.deleteProperty(env, 'TENET_SANDBOX_IMAGE');
  });

  return { close, runIsolated };
}

type WarmPairOutcomeInput = Readonly<{
  after: readonly string[];
  during: readonly string[];
  first: IsolatedResult;
  hostText: string;
  second: IsolatedResult;
}>;

async function runWarmPair({ context, image }: OpenWarmRunnerInput): Promise<WarmPairOutcomeInput> {
  const { close, runIsolated } = openWarmRunner({ context, image });
  const root = await makeProject({ context, files: { 'a.txt': 'original\n' } });
  const realRoot = await realpath(root);
  const first = await runIsolated({ argv: ['/bin/sh', '-c', FIRST_SCRIPT], cwd: '', files: ['a.txt'], root });
  const second = await runIsolated({ argv: ['/bin/sh', '-c', SECOND_SCRIPT], cwd: '', files: ['b.txt'], root });
  const during = await listContainersAt(realRoot);

  await close();

  const after = await listContainersAt(realRoot);
  const hostText = await readFile(`${root}/a.txt`, 'utf-8');

  return { after, during, first, hostText, second };
}

function assertWarmPairOutcome({ after, during, first, hostText, second }: WarmPairOutcomeInput): void {
  const firstHost = first.output.split('\n')[0];
  const secondHost = second.output.split('\n')[0];

  assert.deepEqual([first.exit, second.exit, firstHost === secondHost], [0, 0, true]);
  assert.match(first.output, /a\.txt\nREADONLY\n$/v);
  assert.match(second.output, /original\nCLEAN_TMP\nb\.txt\n$/v);
  assert.deepEqual({ after, duringCount: during.length, hostText }, { after: [], duringCount: 1, hostText: 'original\n' });
}

type WithImageInput = Readonly<{ context: TestContext; run: (image: string) => Promise<void> }>;

async function runWithAvailableImage({ context, run }: WithImageInput): Promise<void> {
  const image = await readAvailableImage(context);

  if (Option.isSome(image)) {
    await run(image.value);
  }
}

async function checkWarmContainerReusesSlotAndIsolates(context: TestContext): Promise<void> {
  async function run(image: string): Promise<void> {
    const outcome = await runWarmPair({ context, image });

    assertWarmPairOutcome(outcome);
  }

  await runWithAvailableImage({ context, run });
}

async function checkWarmContainerTimeoutDestroysSlot(context: TestContext): Promise<void> {
  async function run(image: string): Promise<void> {
    const { runIsolated } = openWarmRunner({ context, image });
    const root = await makeProject({ context, files: {} });
    const realRoot = await realpath(root);
    const timedOut = await runIsolated({ argv: ['sleep', '600'], cwd: '', limits: { wallMs: SHORT_WALL_MS }, root });
    const left = await listContainersAt(realRoot);

    assert.deepEqual({ ended: timedOut.ended, left }, { ended: 'timeout', left: [] });
  }

  await runWithAvailableImage({ context, run });
}

async function checkWarmContainerPinnedDeps(context: TestContext): Promise<void> {
  async function run(image: string): Promise<void> {
    const { runIsolated } = openWarmRunner({ context, image });
    const files = { 'node_modules/.cache/keep': '', 'node_modules/pkg/index.js': 'dep\n' };
    const root = await makeProject({ context, files });
    const first = await runIsolated({ argv: ['/bin/sh', '-c', PINNED_FIRST_SCRIPT], cwd: '', root });
    const second = await runIsolated({ argv: ['/bin/sh', '-c', PINNED_SECOND_SCRIPT], cwd: '', root });

    assert.deepEqual([first.exit, second.exit], [0, 0]);
    assert.match(first.output, /dep\nRO_NM\n$/v);
    assert.match(second.output, /dep\nCLEAN_CACHE\n$/v);
  }

  await runWithAvailableImage({ context, run });
}

void describe('warm container pool', () => {
  void it('reuses one warm container across runs while discarding project and /tmp writes and updating TENET_FILES', async (context) => await checkWarmContainerReusesSlotAndIsolates(context));
  void it('pins read-only node_modules with an isolated writable cache reset between runs', async (context) => await checkWarmContainerPinnedDeps(context));
  void it('destroys a warm container immediately when a run times out', async (context) => await checkWarmContainerTimeoutDestroysSlot(context));
});
