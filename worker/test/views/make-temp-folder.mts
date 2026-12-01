import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import type { TestContext } from 'node:test';

/** Input of `makeTempFolder`: the test's context. */
export type MakeTempFolderInput = Readonly<{ context: TestContext }>;

/**
 * Make a new temporary folder that `tmpdir()` returns for the rest of the test, so the views a test makes land there
 * alone. It is removed, with what is left in it, when the test ends.
 */
export async function makeTempFolder({ context }: MakeTempFolderInput): Promise<string> {
  const outer = tmpdir();
  const prefix = join(outer, 'tenet-temp-');
  const temp = await mkdtemp(prefix);
  const before = env['TMPDIR'];

  env['TMPDIR'] = temp;

  context.after(async () => {
    env['TMPDIR'] = before;

    await rm(temp, { force: true, recursive: true });
  });

  return temp;
}
