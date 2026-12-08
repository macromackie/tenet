/** Reading the demo pack fixture tree into `PackFile[]` with optional overrides and drops. */
import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect } from 'effect';
import type { PackFile } from 'tenet/pack-sync';

const DEMO_URL = new URL('../../fixtures/demo', import.meta.url);
const DEMO_DIR = fileURLToPath(DEMO_URL);
const IO_CONCURRENCY = 8;

/** Input of `readDemoFiles`. */
type ReadDemoFilesInput = {
  readonly drops?: readonly string[];
  readonly overrides?: Readonly<Record<string, string>>;
};

type WalkInput = { readonly base: string; readonly prefix: string };

/** Walk `base` recursively and collect `{ bytes, path }` entries under `prefix`. */
function walkFixture({ base, prefix }: WalkInput): Effect.Effect<readonly PackFile[]> {
  return Effect.gen(function* () {
    const entries: readonly Dirent[] = yield* Effect.promise(async () => await readdir(base, { withFileTypes: true }));

    const collected = yield* Effect.forEach(
      entries,
      (entry) => {
        const disk = join(base, entry.name);
        const rel = `${prefix}/${entry.name}`;

        if (entry.isDirectory()) {
          return walkFixture({ base: disk, prefix: rel });
        }

        return Effect.promise(async (): Promise<readonly PackFile[]> => {
          const bytes = await readFile(disk);

          return [{ bytes: new Uint8Array(bytes), path: rel }];
        });
      },
      { concurrency: IO_CONCURRENCY },
    );

    return collected.flat();
  });
}

type MergeFilesInput = {
  readonly drops: readonly string[];
  readonly overrides: Readonly<Record<string, string>>;
  readonly rawFiles: readonly PackFile[];
};

/** Apply drops and UTF-8 overrides to `rawFiles` and return sorted `PackFile[]`. */
function mergeFiles({ drops, overrides, rawFiles }: MergeFilesInput): readonly PackFile[] {
  const dropPaths = new Set(drops);
  const files = new Map<string, Uint8Array>();

  for (const file of rawFiles) {
    if (!dropPaths.has(file.path)) {
      files.set(file.path, file.bytes);
    }
  }

  for (const [path, text] of Object.entries(overrides)) {
    const bytes = Buffer.from(text, 'utf-8');

    files.set(path, bytes);
  }

  return [...files.keys()].toSorted().flatMap((path) => {
    const bytes = files.get(path);

    if (bytes === undefined) {
      return [];
    }

    return [{ bytes, path }];
  });
}

/** Read `test/fixtures/demo` as `PackFile[]`, applying optional drops and UTF-8 overrides. */
export async function readDemoFiles({ drops = [], overrides = {} }: ReadDemoFilesInput = {}): Promise<readonly PackFile[]> {
  const walking = walkFixture({ base: DEMO_DIR, prefix: 'demo' });
  const rawFiles = await Effect.runPromise(walking);

  return mergeFiles({ drops, overrides, rawFiles });
}
