import { join, posix } from 'node:path';
import type { CgroupPlaces } from './cgroup-types.mts';
import { readText } from './read-text.mts';

/** The hierarchies a run's control group uses. The empty name is the unified version 2 hierarchy. */
const HIERARCHIES = ['', 'memory', 'pids'] as const;

/** A line of `/proc/self/cgroup` is `id:hierarchy names:path`. */
const GROUP_FIELDS = 3;

/** In a line of `/proc/self/mountinfo`, the folder the mount shows and where it is mounted. */
const ROOT_FIELD = 3;
const POINT_FIELD = 4;

/** A mount of a control group file system: the folder it shows, where it is mounted, and its hierarchy names. */
type Mount = Readonly<{ names: readonly string[]; point: string; root: string }>;

type ReadPlaceInput = Readonly<{ groups: ReadonlyMap<string, string>; mounts: readonly Mount[]; name: string }>;

/** Each hierarchy name of `/proc/self/cgroup` mapped to the worker's own path in it. */
function readGroups(text: string): ReadonlyMap<string, string> {
  const entries = text
    .split('\n')
    .map((line) => line.split(':'))
    .filter((fields) => fields.length === GROUP_FIELDS)
    .flatMap(([, names = '', path = '']) => names.split(',').map((name) => [name, path] as const));

  return new Map(entries);
}

/** The control group mounts of `/proc/self/mountinfo`: version 2 under the empty name, version 1 under its controllers. */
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

/** The host folder of the worker's group in one hierarchy, when that hierarchy is mounted over it. */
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

/** Find the worker's own control group folders, from `/proc/self/cgroup` and `/proc/self/mountinfo`. */
export async function readCgroupPlaces(): Promise<CgroupPlaces> {
  const groupText = await readText({ path: '/proc/self/cgroup' });
  const mountText = await readText({ path: '/proc/self/mountinfo' });
  const groups = readGroups(groupText);
  const mounts = readMounts(mountText);
  const places = HIERARCHIES.flatMap((name) => readPlace({ groups, mounts, name }));

  return new Map(places);
}
