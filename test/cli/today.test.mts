/** Unit tests for git `user.name` lookup. */
import { strict as assert } from 'node:assert';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Effect, Option } from 'effect';
import { readGitName } from 'tenet/cli';
import { assertOptionValue } from './support/index.mts';

type RunGitInput = Readonly<{ args: readonly string[]; cwd: string }>;

async function runGit({ args, cwd }: RunGitInput): Promise<void> {
  const work = Effect.callback<boolean>((resume) => {
    const child = execFile('git', args, { cwd }, () => {
      const done = Effect.succeed(true);

      resume(done);
    });

    return Effect.sync(() => {
      child.kill();
    });
  });

  await Effect.runPromise(work);
}

async function checkMissingGitDir(): Promise<void> {
  const missing = await readGitName({ start: '/nonexistent-tenet-git-dir-xyz' });
  const isMissingNone = Option.isNone(missing);

  assert.equal(isMissingNone, true);
}

async function checkConfiguredGitRepo(): Promise<void> {
  const baseTemp = tmpdir();
  const prefix = join(baseTemp, 'tenet-git-name-');
  const folder = await mkdtemp(prefix);

  try {
    await runGit({ args: ['init'], cwd: folder });
    await runGit({ args: ['config', 'user.name', 'Ada Lovelace'], cwd: folder });

    const found = await readGitName({ start: folder });

    assertOptionValue({ actual: found, expected: 'Ada Lovelace' });
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

void describe('cli git identity', () => {
  void it('reads git config user.name and returns none when unavailable', async () => {
    await checkMissingGitDir();
    await checkConfiguredGitRepo();
  });
});
