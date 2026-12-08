/** Looks at a view through commands run in the sandbox, on a copy or an overlay, on Linux or in a container. */
import { strict as assert } from 'node:assert';
import { env, platform } from 'node:process';
import type { Isolated } from 'tenet/protocol';
import { createRunIsolated, type ViewKind } from 'tenet/sandbox';
import { hasImage, runTool } from '../../sandbox/index.mts';
import type { ViewDriver, ViewOptions, ViewPathInput, ViewScriptInput } from './view-driver.mts';

/** The fraction of a second in a time as `stat -c %y` writes it; GNU and BusyBox both write it in full. */
const TIME_FRACTION = /:\d{2}\.(?<fraction>\d+)/v;

const LIST_SCRIPT = String.raw`find . -mindepth 1 ! -type d | sed 's|^\./||' | LC_ALL=C sort`;

/** A sandbox to look through: the kind of view, the image of the container backend or none for Linux, and a name. */
type CreateSandboxDriverInput = Readonly<{ image?: string; kind: ViewKind; name: string }>;

/** The user that owns a project whose container check may use an overlay: a check never runs as root. */
const NOBODY = '65534:65534';

type SelectBackendInput = Omit<CreateSandboxDriverInput, 'name'> & ViewOptions & Readonly<{ script: string }>;

function quote(path: string): string {
  return `'${path.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * Select the container backend for one run when an image is given. A container check uses an overlay only when its
 * user owns the project, so for an overlay the project is given to `nobody`, the user it then runs as.
 */
async function selectBackend({ image, kind, root }: SelectBackendInput): Promise<void> {
  if (image === undefined) {
    return;
  }

  env['TENET_SANDBOX'] = 'container';
  env['TENET_SANDBOX_IMAGE'] = image;

  if (kind === 'overlay') {
    await runTool({ commandArguments: ['-R', NOBODY, root], file: 'chown' });
  }
}

async function runScript(input: SelectBackendInput): Promise<Isolated> {
  const { edits = [], kind, root, scope, script, stateDirectory = '.tenet', tree } = input;
  const runIsolated = createRunIsolated({ stateDirectory, view: kind });
  const treeField = tree !== undefined && { tree };

  await selectBackend(input);

  try {
    return await runIsolated({ ...treeField, argv: ['/bin/sh', '-c', script], cwd: '', edits, root, scope });
  } finally {
    Reflect.deleteProperty(env, 'TENET_SANDBOX');
    Reflect.deleteProperty(env, 'TENET_SANDBOX_IMAGE');
  }
}

async function readOutput(input: SelectBackendInput): Promise<string> {
  const result = await runScript(input);

  assert.equal(result.exit, 0, result.output);

  return result.output;
}

/** A driver that runs each look as a shell command in the sandbox, with the given kind of view. */
export function createSandboxDriver({ image, kind, name }: CreateSandboxDriverInput): ViewDriver {
  const backend = image !== undefined && { image };

  async function listFiles(input: ViewOptions): Promise<readonly string[]> {
    const output = await readOutput({ ...input, ...backend, kind, script: LIST_SCRIPT });

    return output.split('\n').filter((line) => line.length > 0);
  }

  async function readFailure(input: ViewOptions): Promise<string> {
    const result = await runScript({ ...input, ...backend, kind, script: 'true' });

    assert.equal(result.ended, 'spawn');

    return result.output;
  }

  async function readLink(input: ViewPathInput): Promise<string> {
    const path = quote(input.path);
    const output = await readOutput({ ...input, ...backend, kind, script: `readlink ${path}` });

    return output.trim();
  }

  async function readMtime(input: ViewPathInput): Promise<number> {
    const path = quote(input.path);

    if (image === undefined && platform === 'darwin') {
      const darwinOutput = await readOutput({ ...input, kind, script: `stat -f '%Fm' ${path}` });
      const trimmed = darwinOutput.trim();

      return Number(trimmed);
    }

    const output = await readOutput({ ...input, ...backend, kind, script: `stat -c '%Y %y' ${path}` });
    const [seconds = '0'] = output.split(' ');
    const fraction = TIME_FRACTION.exec(output)?.groups?.['fraction'] ?? '0';

    return Number(`${seconds}.${fraction}`);
  }

  async function readText(input: ViewPathInput): Promise<string> {
    const path = quote(input.path);

    return await readOutput({ ...input, ...backend, kind, script: `cat ${path}` });
  }

  async function writeAndRead(input: ViewScriptInput): Promise<string> {
    return await readOutput({ ...input, ...backend, kind });
  }

  async function isAvailable(): Promise<boolean> {
    if (image === undefined) {
      return !(platform === 'darwin' && kind === 'overlay');
    }

    return await hasImage({ image });
  }

  return { canRunCommands: true, isAvailable, listFiles, name, readFailure, readLink, readMtime, readText, writeAndRead };
}
