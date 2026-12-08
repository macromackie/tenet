/** Writing one pack contract's stamped `CONTRACT.md`, assets, stale cleanup, and receipt. */
import { Effect } from 'effect';
import { CASES_DIRECTORY, CHECKS_DIRECTORY, IO_CONCURRENCY } from '../constants.mts';
import type { FileChange, Pack, PackContract, PackSyncError } from '../types.mts';
import { listAssets } from './list-assets.mts';
import { removeAsset } from './remove-asset.mts';
import { syncReceipt } from './sync-receipt.mts';
import { writeAsset } from './write-asset.mts';
import { writePackDocument } from './write-pack-document.mts';

const OWNED_ASSET_FOLDERS = [CHECKS_DIRECTORY, CASES_DIRECTORY] as const;

/** Input of `writePackContract`. */
type WritePackContractInput = {
  readonly contract: PackContract;
  readonly directory: string;
  readonly pack: Pack;
  readonly root: string;
};

type StaleFolderInput = { readonly contract: PackContract; readonly directory: string; readonly folder: string; readonly root: string };

/** Remove files under `checks/` or `cases/` that the pack no longer ships. */
function removeStaleFolder({ contract, directory, folder, root }: StaleFolderInput): Effect.Effect<FileChange, PackSyncError> {
  return Effect.gen(function* () {
    const existing = yield* listAssets({ directory, folder, root });
    const stale = existing.filter((asset) => !contract.assets.has(asset));
    const results = yield* Effect.forEach(stale, (relative) => removeAsset({ directory, relative, root }), { concurrency: IO_CONCURRENCY });

    if (results.includes('changed')) {
      return 'changed' as const;
    }

    return 'unchanged' as const;
  });
}

/** Write a pack contract's stamped `CONTRACT.md`, assets, stale cleanup, and receipt. */
export async function writePackContract({ contract, directory, pack, root }: WritePackContractInput): Promise<FileChange> {
  const program = Effect.gen(function* () {
    const packRef = `${pack.name}@${pack.version}`;
    const doc = yield* writePackDocument({ directory, document: contract.document, packRef, root });
    const assetPairs = [...contract.assets.entries()];
    const writes = yield* Effect.forEach(assetPairs, ([relative, bytes]) => writeAsset({ bytes, directory, relative, root }), { concurrency: IO_CONCURRENCY });
    const stale = yield* Effect.forEach(OWNED_ASSET_FOLDERS, (folder) => removeStaleFolder({ contract, directory, folder, root }), { concurrency: 1 });
    const receiptChange = yield* syncReceipt({ contract, directory, documentText: doc.text, pack, root });
    const changes: readonly FileChange[] = [...writes, ...stale, receiptChange];

    if (doc.hasChanged || changes.includes('changed')) {
      return 'changed' as const;
    }

    return 'unchanged' as const;
  });

  return await Effect.runPromise(program);
}
