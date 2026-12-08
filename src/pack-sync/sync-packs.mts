/** Syncing the packs embedded in this build into a project. */
import { Catalog } from './catalog.mts';
import type { PackSync, PackSyncInput } from './types.mts';

/** Sync the embedded packs into the project described by `input`. */
export async function syncPacks(input: PackSyncInput): Promise<PackSync> {
  const catalog = Catalog.readEmbedded();

  return await catalog.sync(input);
}
