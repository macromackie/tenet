/** Creating a per-run Linux control group (cgroup v2 unified or v1 memory+pids). */
import { randomUUID } from 'node:crypto';
import { mkdir, rmdir, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Cgroup, CgroupLimits, CgroupPlaces, Counter } from './cgroup-types.mts';
import { readText } from './read-text.mts';
import { removeCgroup } from './remove-cgroup.mts';

type Setting = readonly [string, string];
type Hierarchy = Readonly<{ counter: Counter; name: string; settings: readonly Setting[] }>;
type Made = Readonly<{ directory: string; hierarchy: Hierarchy }>;
type Mount = Readonly<{ names: readonly string[]; point: string; root: string }>;

type CanWriteSettingsInput = Readonly<{ directory: string; settings: readonly Setting[] }>;
type MakeChildInput = Readonly<{ name: string; parent: string; settings: readonly Setting[] }>;
type ReadPlaceInput = Readonly<{ groups: ReadonlyMap<string, string>; mounts: readonly Mount[]; name: string }>;
type HasControllersInput = Readonly<{ parent: string }>;
type MakeUnifiedCgroupInput = Readonly<{ limits: CgroupLimits; name: string; places: CgroupPlaces }>;
type MakeHierarchyInput = Readonly<{ hierarchy: Hierarchy; name: string; places: CgroupPlaces }>;
type WriteSwapLimitInput = Readonly<{ cgroup: Cgroup; limits: CgroupLimits }>;
type MakeSplitCgroupInput = Readonly<{ limits: CgroupLimits; name: string; places: CgroupPlaces }>;
type MakeCgroupInput = Readonly<{ limits: CgroupLimits }>;

const CONTROLLERS = ['memory', 'pids'] as const;
const HIERARCHIES = ['', 'memory', 'pids'] as const;
const GROUP_FIELDS = 3;
const ROOT_FIELD = 3;
const POINT_FIELD = 4;
const WRITE_CONCURRENCY = 1;
const MAKE_CONCURRENCY = 1;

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

async function makeChild({ name, parent, settings }: MakeChildInput): Promise<Option.Option<string>> {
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

function readGroups(text: string): ReadonlyMap<string, string> {
  const entries = text
    .split('\n')
    .map((line) => line.split(':'))
    .filter((fields) => fields.length === GROUP_FIELDS)
    .flatMap(([, names = '', path = '']) => names.split(',').map((name) => [name, path] as const));

  return new Map(entries);
}

function readMounts(text: string): readonly Mount[] {
  return text.split('\n').flatMap((line): readonly Mount[] => {
    const [left = '', right = ''] = line.split(' - ');
    const fields = left.split(' ');
    const root = fields.at(ROOT_FIELD) ?? '';
    const point = fields.at(POINT_FIELD) ?? '';
    const [type = '', , options = ''] = right.split(' ');

    if (type === 'cgroup2') {
      return [{ names: [''], point, root }];
    }

    if (type === 'cgroup') {
      return [{ names: options.split(','), point, root }];
    }

    return [];
  });
}

function readPlace({ groups, mounts, name }: ReadPlaceInput): readonly (readonly [string, string])[] {
  const path = groups.get(name);
  const mount = mounts.find((one) => one.names.includes(name));

  if (path === undefined || mount === undefined) {
    return [];
  }

  const inside = posix.relative(mount.root, path);
  const isOutside = inside === '..' || inside.startsWith('../');

  if (isOutside) {
    return [];
  }

  return [[name, join(mount.point, inside)]];
}

async function readCgroupPlaces(): Promise<CgroupPlaces> {
  const groupText = await readText({ path: '/proc/self/cgroup' });
  const mountText = await readText({ path: '/proc/self/mountinfo' });
  const groups = readGroups(groupText);
  const mounts = readMounts(mountText);
  const places = HIERARCHIES.flatMap((name) => readPlace({ groups, mounts, name }));

  return new Map(places);
}

async function hasControllers({ parent }: HasControllersInput): Promise<boolean> {
  const file = join(parent, 'cgroup.subtree_control');
  const text = await readText({ path: file });
  const enabled = text.split(/\s+/v);

  return CONTROLLERS.every((controller) => enabled.includes(controller));
}

async function makeUnifiedCgroup({ limits, name, places }: MakeUnifiedCgroupInput): Promise<Option.Option<Cgroup>> {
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

async function makeHierarchy({ hierarchy, name, places }: MakeHierarchyInput): Promise<readonly Made[]> {
  const parent = places.get(hierarchy.name);

  if (parent === undefined) {
    return [];
  }

  const made = await makeChild({ name, parent, settings: hierarchy.settings });
  const dirs = Option.toArray(made);

  return dirs.map((directory) => ({ directory, hierarchy }));
}

async function writeSwapLimit({ cgroup, limits }: WriteSwapLimitInput): Promise<void> {
  const [directory = ''] = cgroup.dirs;
  const file = join(directory, 'memory.memsw.limit_in_bytes');
  const value = String(limits.memoryBytes);

  async function writeLimit(): Promise<void> {
    await writeFile(file, value);
  }

  await settle({ run: writeLimit });
}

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

async function makeSplitCgroup({ limits, name, places }: MakeSplitCgroupInput): Promise<Option.Option<Cgroup>> {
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

/**
 * Make a control group for one run under this process's own: version 2 when its group delegates memory and pids, else
 * version 1 memory and pids groups. None when neither can be made, and resource limits stay the fallback.
 */
export async function makeCgroup({ limits }: MakeCgroupInput): Promise<Option.Option<Cgroup>> {
  const places = await readCgroupPlaces();
  const name = `tenet-${randomUUID()}`;
  const unified = await makeUnifiedCgroup({ limits, name, places });

  if (Option.isSome(unified)) {
    return unified;
  }

  return await makeSplitCgroup({ limits, name, places });
}
