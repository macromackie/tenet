/** Converting a `PackSync` result into `tenet.report/1` file `Change` entries. */
import { buildContractDirectory, CONFIG_FILE, CONTRACT_FILE, type Project } from '../../contracts/index.mts';
import type { PackSync, RemovedContract } from '../../pack-sync/index.mts';
import type { Change } from '../../report/index.mts';

/** Input of `buildSyncChanges`. */
type BuildSyncChangesInput = Readonly<{ project: Project; sync: PackSync }>;

type ContractPathInput = Readonly<{ name: string; project: Project }>;
type RemovedInput = Readonly<{ project: Project; removed: RemovedContract }>;
type SyncOnlyInput = Readonly<{ sync: PackSync }>;

function buildContractPath({ name, project }: ContractPathInput): string {
  const directory = buildContractDirectory({ name, project, scope: '' });

  return `${directory}/${CONTRACT_FILE}`;
}

function buildConfigChanges({ sync }: SyncOnlyInput): readonly Change[] {
  switch (sync.config) {
    case 'created':
    case 'updated': {
      const listedPacks = sync.configured.join(', ');

      return [{ action: sync.config, path: CONFIG_FILE, what: `uses the packs ${listedPacks}` }];
    }
    case 'unchanged': {
      return [];
    }
  }
}

function buildRemovedChange({ project, removed }: RemovedInput): Change {
  const path = buildContractPath({ name: removed.name, project });

  if (removed.notes === undefined) {
    return { action: 'removed', path, what: 'no longer applies' };
  }

  return { action: 'removed', path, what: `no longer applies; its notes stay at ${removed.notes}` };
}

/** Converts the config and contract writes performed by `syncPacks` into report `Change[]`. */
export function buildSyncChanges({ project, sync }: BuildSyncChangesInput): readonly Change[] {
  const configChanges = buildConfigChanges({ sync });

  const added = sync.added.map((name): Change => ({
    action: 'created',
    path: buildContractPath({ name, project }),
    what: 'added from its pack',
  }));

  const updated = sync.updated.map((name): Change => ({
    action: 'updated',
    path: buildContractPath({ name, project }),
    what: 'updated from its pack',
  }));

  const removed = sync.removed.map((entry) => buildRemovedChange({ project, removed: entry }));

  return [...configChanges, ...added, ...updated, ...removed];
}
