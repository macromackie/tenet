import type { Dirent } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { readDirectoryEntries, UNWALKED_DIRECTORIES } from '../folders/index.mts';
import { readEntry } from '../read-entry.mts';
import { settle } from '../settle.mts';
import { type CloneOutcome, type ClonePair, runClonePairs } from './run-clonefile.mts';

/** How many project folders are read at once when locating skipped entries. */
const WALK_CONCURRENCY = 8;

/** Prefix depth where relative path ancestors begin (first path segment). */
const FIRST_ANCESTOR_LENGTH = 1;

/** Asks whether an entry is left out. `path` is relative to the source, written with `/`. */
type SkipCheckInput = Readonly<{ name: string; path: string }>;

/** Predicate that says whether a relative entry is left out of the cloned view. */
type IsSkipped = (input: SkipCheckInput) => boolean;

/** Input of `tryCloneTree`: the skip rule, source folder and non-existent target folder. */
type TryCloneTreeInput = Readonly<{ isSkipped: IsSkipped; source: string; target: string }>;

/** The folders to create and the entries to bulk-clone into them. */
type ClonePlan = Readonly<{ directories: readonly string[]; pairs: readonly ClonePair[] }>;

type FindSkippedInput = Readonly<{ isSkipped: IsSkipped; path: string; source: string }>;

type PlanDirectoryInput = Readonly<{
  ancestors: ReadonlySet<string>;
  path: string;
  skippedEntries: ReadonlySet<string>;
  source: string;
  target: string;
}>;

type PlanDirectory = (input: PlanDirectoryInput) => Promise<ClonePlan>;

type PlanChildInput = PlanDirectoryInput & Readonly<{ entry: Dirent; planNested: PlanDirectory }>;

type ExecutePlanInput = Readonly<{ plan: ClonePlan; target: string }>;

const NO_PLAN = { directories: [], pairs: [] } as const satisfies ClonePlan;

function joinRelative({ name, path }: SkipCheckInput): string {
  if (path.length === 0) {
    return name;
  }

  return `${path}/${name}`;
}

/**
 * Find every topmost entry `isSkipped` hides, without recursing into large dependency or build folders.
 * `isSkipped` runs before the unwalked-directory check so replaced scopes still hide nested `node_modules` or `target`.
 */
async function findSkippedPaths({ isSkipped, path, source }: FindSkippedInput): Promise<readonly string[]> {
  const folder = join(source, path);
  const entries = await readDirectoryEntries(folder);

  async function inspectEntry(entry: Dirent): Promise<readonly string[]> {
    const child = joinRelative({ name: entry.name, path });

    if (isSkipped({ name: entry.name, path: child })) {
      return [child];
    }

    if (entry.isDirectory() && !UNWALKED_DIRECTORIES.has(entry.name)) {
      return await findSkippedPaths({ isSkipped, path: child, source });
    }

    return [];
  }

  const scanning = Effect.forEach(entries, (entry) => Effect.promise(async () => await inspectEntry(entry)), {
    concurrency: WALK_CONCURRENCY,
  });

  const found = await Effect.runPromise(scanning);

  return found.flat();
}

/** Every ancestor folder of a skipped path must be created individually so skipped entries are never cloned. */
function collectAncestors(skippedPaths: readonly string[]): ReadonlySet<string> {
  const ancestors = new Set<string>(['']);

  for (const skippedPath of skippedPaths) {
    const parts = skippedPath.split('/');

    for (let depth = FIRST_ANCESTOR_LENGTH; depth < parts.length; depth += 1) {
      const ancestor = parts.slice(0, depth).join('/');

      ancestors.add(ancestor);
    }
  }

  return ancestors;
}

function mergePlans(plans: readonly ClonePlan[]): ClonePlan {
  const directories = plans.flatMap((plan) => plan.directories);
  const pairs = plans.flatMap((plan) => plan.pairs);

  return { directories, pairs };
}

async function planChild({ ancestors, entry, path, planNested, skippedEntries, source, target }: PlanChildInput): Promise<ClonePlan> {
  const child = joinRelative({ name: entry.name, path });

  if (skippedEntries.has(child)) {
    return NO_PLAN;
  }

  const to = join(target, child);

  if (entry.isDirectory() && ancestors.has(child)) {
    const subPlan = await planNested({ ancestors, path: child, skippedEntries, source, target });

    return { directories: [to, ...subPlan.directories], pairs: subPlan.pairs };
  }

  if (entry.isDirectory() || entry.isFile() || entry.isSymbolicLink()) {
    return { directories: [], pairs: [{ isDirectory: entry.isDirectory(), source: join(source, child), target: to }] };
  }

  return NO_PLAN;
}

/** Descend only through ancestors of skipped paths; every other entry becomes one atomic `clonefile(2)` pair. */
async function planDirectory(input: PlanDirectoryInput): Promise<ClonePlan> {
  const folder = join(input.source, input.path);
  const entries = await readdir(folder, { withFileTypes: true });
  const nested: ClonePlan[] = [];

  for (const entry of entries) {
    // oxlint-disable-next-line no-await-in-loop -- Only ancestor folders of skipped paths are descended here.
    const childPlan = await planChild({ ...input, entry, planNested: planDirectory });

    nested.push(childPlan);
  }

  return mergePlans(nested);
}

function isWorthCloning(plan: ClonePlan): boolean {
  return plan.pairs.length === 0 || plan.pairs.some((pair) => pair.isDirectory);
}

async function buildClonePlan({ isSkipped, source, target }: TryCloneTreeInput): Promise<Option.Option<ClonePlan>> {
  const skippedPaths = await findSkippedPaths({ isSkipped, path: '', source });
  const skippedEntries = new Set(skippedPaths);
  const ancestors = collectAncestors(skippedPaths);

  async function buildRootPlan(): Promise<ClonePlan> {
    return await planDirectory({ ancestors, path: '', skippedEntries, source, target });
  }

  const planned = await settle({ run: buildRootPlan });

  if (Result.isFailure(planned) || !isWorthCloning(planned.success)) {
    return Option.none();
  }

  return Option.some(planned.success);
}

async function createDirectories(directories: readonly string[]): Promise<void> {
  for (const directory of directories) {
    // oxlint-disable-next-line no-await-in-loop -- Parents appear before children so each folder is created in order.
    await mkdir(directory, { recursive: true });
  }
}

async function executePlan({ plan, target }: ExecutePlanInput): Promise<CloneOutcome> {
  const directories = [target, ...plan.directories];

  async function makeAllDirectories(): Promise<void> {
    await createDirectories(directories);
  }

  async function removePartialTarget(): Promise<void> {
    await rm(target, { force: true, recursive: true });
  }

  const made = await settle({ run: makeAllDirectories });

  if (Result.isSuccess(made) && (await runClonePairs(plan.pairs)) === 'cloned') {
    return 'cloned';
  }

  await settle({ run: removePartialTarget });

  return 'fallback';
}

/**
 * Copy a folder on macOS APFS by invoking `clonefile(2)` on every non-skipped subtree that holds no skipped
 * descendants. Returns `'fallback'` when `target` already exists, when there are no directories to bulk-clone, or
 * when APFS cloning fails (such as across volumes), cleaning up any partial target so the caller can fall back cleanly.
 */
export async function tryCloneTree({ isSkipped, source, target }: TryCloneTreeInput): Promise<CloneOutcome> {
  const existing = await readEntry({ path: target, shouldFollow: false });

  if (Option.isSome(existing)) {
    return 'fallback';
  }

  const plan = await buildClonePlan({ isSkipped, source, target });

  if (Option.isNone(plan)) {
    return 'fallback';
  }

  return await executePlan({ plan: plan.value, target });
}
