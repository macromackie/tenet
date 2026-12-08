/** Turns the import paths a model named into links to pieces and to existing contracts. */

import type { Contract } from '../../protocol/index.mts';
import { type PathIndex, resolvePath } from './paths/index.mts';
import type { Piece, PieceImport } from './types.mts';

/** A piece with the import paths the model named for it, before they are resolved. */
export type Surveyed = { readonly imports: readonly string[]; readonly piece: Piece };

/** Input of `resolveImports`. */
type ResolveImportsInput = {
  readonly contracts: readonly Contract[];
  readonly index: PathIndex;
  readonly surveyed: readonly Surveyed[];
};

type Owners = ReadonlyMap<string, PieceImport>;

type ReadOwnersInput = { readonly contracts: readonly Contract[]; readonly surveyed: readonly Surveyed[] };

type ResolveOneInput = { readonly entry: Surveyed; readonly index: PathIndex; readonly owners: Owners };

/** The owner of each file: the existing contract that governs it, or else the piece that covers it. */
function readOwners({ contracts, surveyed }: ReadOwnersInput): Owners {
  const pieceOwners = surveyed.flatMap(({ piece }) =>
    piece.files.map((file): readonly [string, PieceImport] => [file, { piece: piece.path }]),
  );

  const contractOwners = contracts.flatMap((contract) =>
    contract.governed.map((file): readonly [string, PieceImport] => [file, { contract: contract.name }]),
  );

  return new Map([...pieceOwners, ...contractOwners]);
}

/** The distinct owners of the files a piece imports, leaving out the piece itself and files no one owns. */
function resolveOne({ entry, index, owners }: ResolveOneInput): Piece {
  const files = entry.imports.flatMap((path) => resolvePath({ index, path }));

  const links = files.flatMap((file): readonly (readonly [string, PieceImport])[] => {
    const owner = owners.get(file);

    if (owner === undefined || ('piece' in owner && owner.piece === entry.piece.path)) {
      return [];
    }

    const key = JSON.stringify(owner);

    return [[key, owner]];
  });

  const distinctLinks = new Map(links);

  return { ...entry.piece, imports: [...distinctLinks.values()] };
}

/** Resolves the imports of every surveyed piece. */
export function resolveImports({ contracts, index, surveyed }: ResolveImportsInput): readonly Piece[] {
  const owners = readOwners({ contracts, surveyed });

  return surveyed.map((entry) => resolveOne({ entry, index, owners }));
}
