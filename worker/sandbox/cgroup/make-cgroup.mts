import { randomUUID } from 'node:crypto';
import { Option } from 'effect';
import type { Cgroup, CgroupLimits } from './cgroup-types.mts';
import { makeSplitCgroup } from './make-split-cgroup.mts';
import { makeUnifiedCgroup } from './make-unified-cgroup.mts';
import { readCgroupPlaces } from './read-cgroup-places.mts';

/** Input of `makeCgroup`. */
type MakeCgroupInput = Readonly<{ limits: CgroupLimits }>;

/**
 * Make a control group for one run under the worker's own: version 2 when its group delegates memory and pids, else
 * version 1 memory and pids groups. None when the worker can make neither, and the resource limits stay the fallback.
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
