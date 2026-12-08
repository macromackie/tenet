import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import type { TestContext } from 'node:test';

const INITIAL_TMPDIR = env['TMPDIR'];
const INITIAL_OUTER = tmpdir();

/** Input of `makeTempFolder`: the test's context. */
type MakeTempFolderInput = Readonly<{ context: TestContext }>;

function restoreTmpdir(): void {
  if (INITIAL_TMPDIR === undefined) {
    Reflect.deleteProperty(env, 'TMPDIR');

    return;
  }

  env['TMPDIR'] = INITIAL_TMPDIR;
}

/**
 * Make a new temporary folder that `tmpdir()` returns for the rest of the test, so the views a test makes land there
 * alone. It is removed, with what is left in it, when the test ends.
 */
export async function makeTempFolder({ context }: MakeTempFolderInput): Promise<string> {
  const prefix = join(INITIAL_OUTER, 'tenet-temp-');
  const temp = await mkdtemp(prefix);

  env['TMPDIR'] = temp;

  context.after(async () => {
    if (env['TMPDIR'] === temp) {
      restoreTmpdir();
    }

    await rm(temp, { force: true, recursive: true });
  });

  return temp;
}
