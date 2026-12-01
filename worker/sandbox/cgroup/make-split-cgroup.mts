import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Cgroup, CgroupLimits, CgroupPlaces, Counter } from './cgroup-types.mts';
import { makeChild, type Setting } from './make-child.mts';
import { removeCgroup } from './remove-cgroup.mts';

/** Input of `makeSplitCgroup`: the limits, the new groups' name and the worker's own groups. */
type MakeSplitCgroupInput = Readonly<{ limits: CgroupLimits; name: string; places: CgroupPlaces }>;

/** One version 1 hierarchy, memory first: its name, its settings and the event count file and key that rise at its limit. */
type Hierarchy = Readonly<{ counter: Counter; name: string; settings: readonly Setting[] }>;

/** A group made in one hierarchy. */
type Made = Readonly<{ directory: string; hierarchy: Hierarchy }>;

/** Each group is made one after another. */
const MAKE_CONCURRENCY = 1;

type MakeHierarchyInput = Readonly<{ hierarchy: Hierarchy; name: string; places: CgroupPlaces }>;

async function makeHierarchy({ hierarchy, name, places }: MakeHierarchyInput): Promise<readonly Made[]> {
  const parent = places.get(hierarchy.name);

  if (parent === undefined) {
    return [];
  }

  const made = await makeChild({ name, parent, settings: hierarchy.settings });
  const dirs = Option.toArray(made);

  return dirs.map((directory) => ({ directory, hierarchy }));
}

type WriteSwapLimitInput = Readonly<{ cgroup: Cgroup; limits: CgroupLimits }>;

/** Limit memory and swap together in the memory group, which comes first, where swap is counted, so a run cannot swap past its memory limit. */
async function writeSwapLimit({ cgroup, limits }: WriteSwapLimitInput): Promise<void> {
  const [directory = ''] = cgroup.dirs;
  const file = join(directory, 'memory.memsw.limit_in_bytes');
  const value = String(limits.memoryBytes);

  async function writeLimit(): Promise<void> {
    await writeFile(file, value);
  }

  await settle({ run: writeLimit });
}

/** The run's group across the hierarchies it was made in. */
function buildCgroup(groups: readonly Made[]): Cgroup {
  const dirs = groups.map((one) => one.directory);
  const counters = groups.map(({ directory, hierarchy }) => ({ file: join(directory, hierarchy.counter.file), key: hierarchy.counter.key }));
  const procs = dirs.map((directory) => join(directory, 'cgroup.procs'));

  return { counters, dirs, procs };
}

function buildHierarchies(limits: CgroupLimits): readonly Hierarchy[] {
  return [
    { counter: { file: 'memory.oom_control', key: 'oom_kill' }, name: 'memory', settings: [['memory.limit_in_bytes', String(limits.memoryBytes)]] },
    { counter: { file: 'pids.events', key: 'max' }, name: 'pids', settings: [['pids.max', String(limits.processes)]] },
  ];
}

/**
 * Version 1 groups in the memory and pids hierarchies, or none when either cannot be made. Swap is often not counted,
 * so its limit is written where it can be and not required.
 */
export async function makeSplitCgroup({ limits, name, places }: MakeSplitCgroupInput): Promise<Option.Option<Cgroup>> {
  const hierarchies = buildHierarchies(limits);

  const making = Effect.forEach(hierarchies, (hierarchy) => Effect.promise(async () => await makeHierarchy({ hierarchy, name, places })), {
    concurrency: MAKE_CONCURRENCY,
  });

  const made = await Effect.runPromise(making);
  const groups = made.flat();
  const cgroup = buildCgroup(groups);

  if (groups.length < hierarchies.length) {
    await removeCgroup({ cgroup });

    return Option.none();
  }

  await writeSwapLimit({ cgroup, limits });

  return Option.some(cgroup);
}
