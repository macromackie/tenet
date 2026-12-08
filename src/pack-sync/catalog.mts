/** Validated pack catalog: embedded packs or arbitrary pack file sets, detection, and sync. */
import { buildSyncError } from './build-sync-error.mts';
import { NOT_FOUND } from './constants.mts';
import { readEmbeddedPackFiles } from './embedded-packs.mts';
import { readPack } from './parse/index.mts';
import { syncCatalog } from './sync.mts';
import type { Pack, PackFile, PackSync, PackSyncInput } from './types.mts';

/** Input of `Catalog.build`. */
type BuildCatalogInput = { readonly files: readonly PackFile[] };

type CatalogConstructorInput = { readonly packs: readonly Pack[] };
type VerifyUniqueInput = { readonly folder: string; readonly pack: Pack; readonly seenNames: ReadonlySet<string> };

/** Group raw pack files by their top-level `<pack-folder>` prefix. */
function groupByPackFolder({ files }: BuildCatalogInput): ReadonlyMap<string, readonly PackFile[]> {
  const folders = new Map<string, readonly PackFile[]>();

  for (const file of files) {
    const slash = file.path.indexOf('/');

    if (slash === NOT_FOUND) {
      throw buildSyncError({ problem: { message: 'a pack file lies outside a pack folder', path: file.path } });
    }

    const folder = file.path.slice(0, slash);
    const existing = folders.get(folder) ?? [];

    folders.set(folder, [...existing, file]);
  }

  return folders;
}

/** Verify no contract name in `pack` was already claimed, returning the updated set of names. */
function claimContractNames({ folder, pack, seenNames }: VerifyUniqueInput): ReadonlySet<string> {
  const nextNames = new Set(seenNames);

  for (const contract of pack.contracts) {
    if (nextNames.has(contract.name)) {
      const message = `the contract name ${JSON.stringify(contract.name)} is shipped by two packs`;

      throw buildSyncError({ problem: { message, path: folder } });
    }

    nextNames.add(contract.name);
  }

  return nextNames;
}

/** A validated set of packs, sorted by folder name, ready for detection and syncing. */
export class Catalog {
  readonly packs: readonly Pack[];

  private constructor({ packs }: CatalogConstructorInput) {
    this.packs = packs;
  }

  /** Build a catalog from raw pack files whose paths begin with `<pack-folder>/`. */
  static build({ files }: BuildCatalogInput): Catalog {
    const folderMap = groupByPackFolder({ files });
    const sortedNames = [...folderMap.keys()].toSorted();
    const packs: Pack[] = [];
    let seenNames: ReadonlySet<string> = new Set();

    for (const folder of sortedNames) {
      const packFiles = folderMap.get(folder) ?? [];
      const pack = readPack({ files: packFiles, folder });

      seenNames = claimContractNames({ folder, pack, seenNames });

      packs.push(pack);
    }

    return new Catalog({ packs });
  }

  /** Load the catalog of packs embedded in this build. */
  static readEmbedded(): Catalog {
    const files = readEmbeddedPackFiles();

    return Catalog.build({ files });
  }

  /** Sync this catalog's packs into the project described by `input`. */
  async sync(input: PackSyncInput): Promise<PackSync> {
    return await syncCatalog({ input, packs: this.packs });
  }
}
