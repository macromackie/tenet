import { join } from 'node:path';
import { Option } from 'effect';
import type { Cgroup, CgroupLimits, CgroupPlaces } from './cgroup-types.mts';
import { makeChild, type Setting } from './make-child.mts';
import { readText } from './read-text.mts';

/** The controllers a run's group needs. */
const CONTROLLERS = ['memory', 'pids'] as const;

/** Input of `makeUnifiedCgroup`: the limits, the new group's name and the worker's own groups. */
type MakeUnifiedCgroupInput = Readonly<{ limits: CgroupLimits; name: string; places: CgroupPlaces }>;

type HasControllersInput = Readonly<{ parent: string }>;

/** Whether the group hands memory and pids control to the groups made under it. */
async function hasControllers({ parent }: HasControllersInput): Promise<boolean> {
  const file = join(parent, 'cgroup.subtree_control');
  const text = await readText({ path: file });
  const enabled = text.split(/\s+/v);

  return CONTROLLERS.every((controller) => enabled.includes(controller));
}

/** A version 2 group under the worker's own, when that group hands memory and pids control to its children. */
export async function makeUnifiedCgroup({ limits, name, places }: MakeUnifiedCgroupInput): Promise<Option.Option<Cgroup>> {
  const parent = places.get('');

  if (parent === undefined || !(await hasControllers({ parent }))) {
    return Option.none();
  }

  const memory = String(limits.memoryBytes);
  const settings: readonly Setting[] = [['memory.max', memory], ['memory.swap.max', '0'], ['pids.max', String(limits.processes)]];
  const made = await makeChild({ name, parent, settings });

  return Option.map(made, (directory) => ({
    counters: [{ file: join(directory, 'memory.events'), key: 'oom_kill' }, { file: join(directory, 'pids.events'), key: 'max' }],
    dirs: [directory],
    procs: [join(directory, 'cgroup.procs')],
  }));
}
