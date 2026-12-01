import { strict as assert } from 'node:assert';
import { env } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { assertSandboxAvailable } from '../../sandbox/index.mts';
import { hasImage } from './has-image.mts';
import { listContainersAt } from './list-containers-at.mts';
import { makeProject } from './make-project.mts';
import { readText } from './read-text.mts';
import { runTool } from './run-tool.mts';
import { runIsolated } from './test-sandbox.mts';

const IMAGE = 'alpine:3.20';
const SHORT_WALL_MS = 3_000;

type SelectContainerInput = Readonly<{ context: TestContext; image: string }>;

function selectContainer({ context, image }: SelectContainerInput): void {
  env['TENET_SANDBOX'] = 'container';
  env['TENET_SANDBOX_IMAGE'] = image;

  context.after(() => {
    Reflect.deleteProperty(env, 'TENET_SANDBOX');
    Reflect.deleteProperty(env, 'TENET_SANDBOX_IMAGE');
  });
}

/** Use the container backend for this test, or skip it when Docker or the image is missing. */
async function canStartContainer(context: TestContext): Promise<boolean> {
  const isReady = await hasImage({ image: IMAGE });

  if (!isReady) {
    context.skip(`docker or the ${IMAGE} image is not available`);

    return false;
  }

  selectContainer({ context, image: IMAGE });

  return true;
}

async function checkContainerBackendRefusesToStart(context: TestContext): Promise<void> {
  selectContainer({ context, image: '' });

  const preflight = assertSandboxAvailable();

  await assert.rejects(preflight, /TENET_SANDBOX_IMAGE/v);
}

async function checkContainerPreflightPassesWhenImage(context: TestContext): Promise<void> {
  const isStarted = await canStartContainer(context);

  if (!isStarted) {
    return;
  }

  await assertSandboxAvailable();
}

async function checkContainerBackendHasNoNetwork(context: TestContext): Promise<void> {
  if (!(await canStartContainer(context))) {
    return;
  }

  const root = await makeProject({ context, files: { 'a.txt': 'original\n' } });
  const script = 'echo changed > a.txt; cat a.txt; wc -l < /proc/net/dev; env | sort';
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', env: { EXTRA: 'given' }, root });
  const text = await readText({ path: 'a.txt', root });

  assert.equal(result.exit, 0, result.output);
  assert.match(result.output, /^changed\n3\n/v);
  assert.match(result.output, /^CI=1$[^]*^EXTRA=given$/mv);
  assert.equal(text, 'original\n');
}

async function checkContainerBackendMountsListOf(context: TestContext): Promise<void> {
  if (!(await canStartContainer(context))) {
    return;
  }

  const root = await makeProject({ context, files: { 'a.txt': 'a\n' } });
  const script = 'echo "$TENET_FILES"; cat "$TENET_FILES"; ls';
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', files: ['a.txt', 'b/c.txt'], root });

  assert.equal(result.output, '/tmp/tenet-files.txt\na.txt\nb/c.txt\na.txt\n');
}

async function checkContainerRunThatTimesOut(context: TestContext): Promise<void> {
  const isStarted = await canStartContainer(context);

  if (!isStarted) {
    return;
  }

  const root = await makeProject({ context, files: {} });
  const result = await runIsolated({ argv: ['sleep', '600'], cwd: '', limits: { wallMs: SHORT_WALL_MS }, root });
  const left = await listContainersAt(root);

  assert.equal(result.ended, 'timeout');
  assert.deepEqual(left, []);
}

/** Input of `readMountKind`: a project root, the test's context, and the user to give the project to, if any. */
type ReadMountKindInput = Readonly<{ context: TestContext; owner?: string }>;

/** How the container shows a project at its path: `overlay`, or the type of the folder a copy is bound from. */
async function readMountKind({ context, owner }: ReadMountKindInput): Promise<string> {
  const root = await makeProject({ context, files: { 'a.txt': 'a\n' } });

  if (owner !== undefined) {
    await runTool({ commandArguments: ['-R', owner, root], file: 'chown' });
  }

  const script = `grep " ${root} " /proc/mounts | cut -d ' ' -f 3`;
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', root });

  return result.output.trim();
}

async function checkContainerCheckSeesOverlayWhen(context: TestContext): Promise<void> {
  const isStarted = await canStartContainer(context);

  if (!isStarted) {
    return;
  }

  const owned = await readMountKind({ context, owner: '65534:65534' });
  const shared = await readMountKind({ context });

  assert.equal(owned, 'overlay');
  assert.notEqual(shared, 'overlay');
}

void describe('container', () => {
  // Clause: The sandbox is tested once before any model request is made.
  void it('the container backend refuses to start without an image', async (context) => await checkContainerBackendRefusesToStart(context));
  // Clause: The sandbox is tested once before any model request is made.
  void it('the container preflight passes when the image is present', async (context) => await checkContainerPreflightPassesWhenImage(context));
  // Clause: A sandboxed command has no network.
  void it('the container backend has no network and discards writes', async (context) => await checkContainerBackendHasNoNetwork(context));
  // Clause: A check is told which files its contract governs.
  void it('the container backend mounts the list of governed files in its private /tmp', async (context) => await checkContainerBackendMountsListOf(context));
  // Clause: A command that exceeds a time, memory or process limit ends as an error.
  void it('a container run that times out is removed', async (context) => await checkContainerRunThatTimesOut(context));
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a container check sees an overlay when its user owns the project, and a copy otherwise', async (context) => await checkContainerCheckSeesOverlayWhen(context));
});
