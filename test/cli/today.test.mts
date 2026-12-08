/** Unit tests for UTC date formatting and git `user.name` lookup. */
import { strict as assert } from 'node:assert';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Effect, Option } from 'effect';
import { formatDate, readGitName } from 'tenet/cli';
import { assertOptionValue } from './support/index.mts';

const DAY_SECONDS = 86_400;
const HOUR_SECONDS = 3_600;
const MILLIS_PER_SECOND = 1_000;
const LEAP_DAY_2000 = 11_016;
const END_OF_2024 = 20_088;
const NOV_2026 = 20_787;

type FormatDayInput = Readonly<{ days: number }>;
type RunGitInput = Readonly<{ args: readonly string[]; cwd: string }>;

function formatEpochDay({ days }: FormatDayInput): string {
  const seconds = days * DAY_SECONDS + HOUR_SECONDS;
  const now = new Date(seconds * MILLIS_PER_SECOND);

  return formatDate({ now });
}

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

function checkUtcCalendarDays(): void {
  const epoch = formatEpochDay({ days: 0 });
  const leap = formatEpochDay({ days: LEAP_DAY_2000 });
  const end2024 = formatEpochDay({ days: END_OF_2024 });
  const nov2026 = formatEpochDay({ days: NOV_2026 });

  assert.equal(epoch, '1970-01-01');
  assert.equal(leap, '2000-02-29');
  assert.equal(end2024, '2024-12-31');
  assert.equal(nov2026, '2026-11-30');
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

void describe('cli today and git identity', () => {
  void it('formats the UTC calendar day as YYYY-MM-DD', () => {
    checkUtcCalendarDays();
  });

  void it('reads git config user.name and returns none when unavailable', async () => {
    await checkMissingGitDir();
    await checkConfiguredGitRepo();
  });
});
