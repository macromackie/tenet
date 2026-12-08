/** The pieces `improve` works on: each piece the survey sorted with no contract, and each contract under the paths. */
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import type { KindPiece, LoopPiece } from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { isUnderPaths } from '../is-under-paths.mts';

/** Pieces are sized one after another. */
const SIZE_CONCURRENCY = 1;

/** Input of `readLoopPieces`. `order` is the survey's order, `contracts` those on disk, and `paths` the named paths. */
type ReadLoopPiecesInput = {
  readonly contracts: readonly Contract[];
  readonly order: readonly KindPiece[];
  readonly paths: readonly string[];
  readonly root: string;
};

/** Input of `sumSizes`. */
type SumSizesInput = { readonly files: readonly string[]; readonly root: string };

/** The total size in bytes of some project files. */
async function sumSizes({ files, root }: SumSizesInput): Promise<number> {
  let total = 0;

  for (const file of files) {
    const path = join(root, file);
    // oxlint-disable-next-line no-await-in-loop -- Files are sized one after another.
    const found = await stat(path);

    total += found.size;
  }

  return total;
}

/**
 * One loop piece for each surveyed piece, with no contract, and one for each existing contract under the paths, at
 * its first governed file. A piece's size is the size of every file it covers.
 */
export async function readLoopPieces({ contracts, order, paths, root }: ReadLoopPiecesInput): Promise<readonly LoopPiece[]> {
  const sizing = Effect.forEach(order, (piece) => Effect.promise(async () => ({ contract: Option.none<Contract>(), path: piece.path, size: await sumSizes({ files: piece.files, root }) })), { concurrency: SIZE_CONCURRENCY });
  const drafted = await Effect.runPromise(sizing);

  const named = contracts.filter((contract) => isUnderPaths({ contract, paths }));
  const governing = Effect.forEach(named, (contract) => Effect.promise(async () => ({ contract: Option.some(contract), path: contract.governed[0] ?? contract.dir, size: await sumSizes({ files: contract.governed, root }) })), { concurrency: SIZE_CONCURRENCY });
  const governed = await Effect.runPromise(governing);

  return [...drafted, ...governed];
}
