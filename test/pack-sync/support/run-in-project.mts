/** Creating and cleaning up temporary project directories for pack-sync tests. */
import type { Dirent } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Effect, Option } from 'effect';

const TEMP_PREFIX = 'tenet-pack-sync-test-';
const IO_CONCURRENCY = 8;

type WriteTextInput = { readonly relative: string; readonly text: string };
type JoinRelInput = { readonly name: string; readonly prefix: string };
type WalkInput = { readonly prefix: string; readonly root: string };
type RootInput = { readonly root: string };

/** Helper methods bound to a temporary test project directory. */
export type TestProject = {
  readonly hasFile: (relative: string) => Promise<boolean>;
  readonly listFiles: () => Promise<readonly string[]>;
  readonly readText: (relative: string) => Promise<string>;
  readonly root: string;
  readonly writeText: (input: WriteTextInput) => Promise<void>;
};

/** Map a missing `lstat` error to `false`. */
function isMissingEntry(): boolean {
  return false;
}

/** Join optional `prefix` and `name` with `/`. */
function joinRel({ name, prefix }: JoinRelInput): string {
  if (prefix.length === 0) {
    return name;
  }

  return `${prefix}/${name}`;
}

/** Recursively list non-dot relative file paths under `root`. */
function walkProjectFiles({ prefix, root }: WalkInput): Effect.Effect<readonly string[]> {
  return Effect.gen(function* () {
    const dir = join(root, prefix);
    const entries: readonly Dirent[] = yield* Effect.promise(async () => await readdir(dir, { withFileTypes: true }));

    const nested = yield* Effect.forEach(
      entries,
      (entry) => {
        const rel = joinRel({ name: entry.name, prefix });

        if (entry.isDirectory()) {
          if (entry.name.startsWith('.')) {
            const empty: readonly string[] = [];

            return Effect.succeed(empty);
          }

          return walkProjectFiles({ prefix: rel, root });
        }

        const single: readonly string[] = [rel];

        return Effect.succeed(single);
      },
      { concurrency: IO_CONCURRENCY },
    );

    return nested.flat().toSorted();
  });
}

/** Build the `TestProject` handle for a freshly created `root`. */
function createProjectHandle({ root }: RootInput): TestProject {
  async function hasFile(relative: string): Promise<boolean> {
    const disk = join(root, relative);

    async function tryStat(): Promise<Awaited<ReturnType<typeof lstat>>> {
      return await lstat(disk);
    }

    const attempt = Effect.tryPromise({ catch: isMissingEntry, try: tryStat });
    const optional = Effect.option(attempt);
    const found = await Effect.runPromise(optional);

    return Option.isSome(found);
  }

  async function listFiles(): Promise<readonly string[]> {
    const walking = walkProjectFiles({ prefix: '', root });

    return await Effect.runPromise(walking);
  }

  async function readText(relative: string): Promise<string> {
    const disk = join(root, relative);

    return await readFile(disk, 'utf-8');
  }

  async function writeText({ relative, text }: WriteTextInput): Promise<void> {
    const disk = join(root, relative);
    const parent = dirname(disk);

    await mkdir(parent, { recursive: true });
    await writeFile(disk, text, 'utf-8');
  }

  return { hasFile, listFiles, readText, root, writeText };
}

/** Create a temporary project directory, run `run`, and always remove the directory afterward. */
export async function runInProject<Result>(run: (project: TestProject) => Promise<Result>): Promise<Result> {
  const baseTemp = tmpdir();
  const prefix = join(baseTemp, TEMP_PREFIX);
  const root = await mkdtemp(prefix);
  const project = createProjectHandle({ root });
  const running = Effect.promise(async () => await run(project));

  const cleanup = Effect.promise(async () => {
    await rm(root, { force: true, recursive: true });
  });

  const guarded = Effect.ensuring(running, cleanup);

  return await Effect.runPromise(guarded);
}
