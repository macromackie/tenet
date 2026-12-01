import { mkdir, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';

/** One setting written to a control group file: the file name and its value. */
export type Setting = readonly [string, string];

/** Input of `makeChild`: the parent group folder, the new group's name, and the settings it must take. */
type MakeChildInput = Readonly<{ name: string; parent: string; settings: readonly Setting[] }>;

type CanWriteSettingsInput = Readonly<{ directory: string; settings: readonly Setting[] }>;

/** Settings are written in order, because some depend on an earlier one. */
const WRITE_CONCURRENCY = 1;

/** Write every setting, and say whether the group took them all. */
async function canWriteSettings({ directory, settings }: CanWriteSettingsInput): Promise<boolean> {
  async function writeSetting([file, value]: Setting): Promise<void> {
    const path = join(directory, file);

    await writeFile(path, value);
  }

  const writing = Effect.forEach(settings, (setting) => Effect.tryPromise(async () => await writeSetting(setting)), {
    concurrency: WRITE_CONCURRENCY,
  });

  const written = Effect.result(writing);
  const result = await Effect.runPromise(written);

  return Result.isSuccess(result);
}

/** Make a child group and write its settings. A group that cannot take them all is removed again, and none is made. */
export async function makeChild({ name, parent, settings }: MakeChildInput): Promise<Option.Option<string>> {
  const directory = join(parent, name);

  async function makeDirectory(): Promise<void> {
    await mkdir(directory);
  }

  async function removeDirectory(): Promise<void> {
    await rmdir(directory);
  }

  const made = await settle({ run: makeDirectory });

  if (Result.isFailure(made)) {
    return Option.none();
  }

  if (!(await canWriteSettings({ directory, settings }))) {
    await settle({ run: removeDirectory });

    return Option.none();
  }

  return Option.some(directory);
}
