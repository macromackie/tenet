import { constants, type Dirent } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readlink, symlink, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { platform } from 'node:process';
import { Effect } from 'effect';
import { tryCloneTree } from './copy/index.mts';
import { ViewError } from './view-error.mts';

const COPY_CONCURRENCY = 32;
const MS_PER_SECOND = 1_000;

/** Asks whether an entry is left out. `path` is relative to the source, written with `/`. */
type JoinRelativeInput = Readonly<{ name: string; path: string }>;

/** Input of a tree copy. With `shouldRefuseLinks`, a source that holds a link is not copied at all. */
type CopyTreeInput = Readonly<{
  isSkipped: (input: JoinRelativeInput) => boolean;
  shouldRefuseLinks?: boolean;
  source: string;
  target: string;
}>;

type Entries = Readonly<{ dirs: readonly string[]; files: readonly string[]; links: readonly string[] }>;
type WalkInput = Readonly<{ isSkipped: CopyTreeInput['isSkipped']; path: string; source: string }>;
type WalkDirectory = (input: WalkInput) => Promise<Entries>;
type WalkChildInput = Readonly<{ entry: Dirent; path: string; walkDirectory: WalkDirectory; walkInput: WalkInput }>;
type CopyOneFileInput = Readonly<{ path: string; source: string; target: string }>;

const NO_ENTRIES = { dirs: [], files: [], links: [] } as const satisfies Entries;

function joinRelative({ name, path }: JoinRelativeInput): string {
  if (path.length === 0) {
    return name;
  }

  return `${path}/${name}`;
}

function mergeEntries(all: readonly Entries[]): Entries {
  const dirs = all.flatMap((entries) => entries.dirs);
  const files = all.flatMap((entries) => entries.files);
  const links = all.flatMap((entries) => entries.links);

  return { dirs, files, links };
}

async function walkChild({ entry, path, walkDirectory, walkInput }: WalkChildInput): Promise<Entries> {
  if (entry.isDirectory()) {
    // A parent is listed before its children, so it is created first.
    const nested = await walkDirectory({ ...walkInput, path });

    return { ...nested, dirs: [path, ...nested.dirs] };
  }

  if (entry.isFile()) {
    return { ...NO_ENTRIES, files: [path] };
  }

  if (entry.isSymbolicLink()) {
    return { ...NO_ENTRIES, links: [path] };
  }

  return NO_ENTRIES;
}

async function walk(walkInput: WalkInput): Promise<Entries> {
  const { isSkipped, path, source } = walkInput;
  const directory = join(source, path);
  const children = await readdir(directory, { withFileTypes: true });
  const found: Entries[] = [];

  for (const entry of children) {
    const child = joinRelative({ name: entry.name, path });

    if (!isSkipped({ name: entry.name, path: child })) {
      // oxlint-disable-next-line no-await-in-loop -- Folders are walked one at a time, which keeps the number of open handles small.
      const entries = await walkChild({ entry, path: child, walkDirectory: walk, walkInput });

      found.push(entries);
    }
  }

  return mergeEntries(found);
}

async function copyOneFile({ path, source, target }: CopyOneFileInput): Promise<void> {
  const from = join(source, path);
  const to = join(target, path);

  await copyFile(from, to, constants.COPYFILE_FICLONE);

  const stats = await lstat(from);

  // Seconds as a fraction keep sub-millisecond times, which build tools compare.
  const atime = stats.atimeMs / MS_PER_SECOND;
  const mtime = stats.mtimeMs / MS_PER_SECOND;

  await utimes(to, atime, mtime);
}

/** Input of `copyOneLink`: one path, copied from `source` to `target`, as for `copyOneFile`. */
type CopyOneLinkInput = CopyOneFileInput;

async function copyOneLink({ path, source, target }: CopyOneLinkInput): Promise<void> {
  const from = join(source, path);
  const to = join(target, path);
  const text = await readlink(from);

  await symlink(text, to);
}

type AssertNoLinksInput = Readonly<{ entries: Entries; shouldRefuseLinks: boolean }>;

/** A tree case's folder may hold no link, because a link could show the check a file outside the exam. */
function assertNoLinks({ entries, shouldRefuseLinks }: AssertNoLinksInput): void {
  const [link] = entries.links;

  if (shouldRefuseLinks && link !== undefined) {
    const message = `the tree holds a link, ${JSON.stringify(link)}, so it is refused`;

    throw new ViewError({ message });
  }
}

type CopyWalkedInput = Readonly<{ entries: Entries; source: string; target: string }>;

async function copyWalkedEntries({ entries, source, target }: CopyWalkedInput): Promise<void> {
  await mkdir(target, { recursive: true });

  for (const directory of entries.dirs) {
    const made = join(target, directory);

    // oxlint-disable-next-line no-await-in-loop -- Parents come first, so each directory is created after the one that holds it.
    await mkdir(made, { recursive: true });
  }

  const files = Effect.forEach(
    entries.files,
    (path) => Effect.promise(async () => await copyOneFile({ path, source, target })),
    { concurrency: COPY_CONCURRENCY, discard: true },
  );

  const links = Effect.forEach(
    entries.links,
    (path) => Effect.promise(async () => await copyOneLink({ path, source, target })),
    { concurrency: COPY_CONCURRENCY, discard: true },
  );

  const both = Effect.andThen(files, links);

  await Effect.runPromise(both);
}

/** Copy a folder with reflinks where the file system has them, keeping links as links and file times as they are. */
export async function copyTree({ isSkipped, shouldRefuseLinks = false, source, target }: CopyTreeInput): Promise<void> {
  if (!shouldRefuseLinks && platform === 'darwin') {
    const outcome = await tryCloneTree({ isSkipped, source, target });

    if (outcome === 'cloned') {
      return;
    }
  }

  const entries = await walk({ isSkipped, path: '', source });

  assertNoLinks({ entries, shouldRefuseLinks });
  await copyWalkedEntries({ entries, source, target });
}
