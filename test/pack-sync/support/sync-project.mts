/** Syncing a catalog against a temporary test project's current files. */
import type { Catalog, PackSync } from 'tenet/pack-sync';
import type { TestProject } from './run-in-project.mts';

/** Input of `syncProject`. */
type SyncProjectInput = { readonly catalog: Catalog; readonly project: TestProject };

/** List `project`'s files and run `catalog.sync` against `project.root`. */
export async function syncProject({ catalog, project }: SyncProjectInput): Promise<PackSync> {
  const files = await project.listFiles();

  return await catalog.sync({ files, root: project.root });
}
