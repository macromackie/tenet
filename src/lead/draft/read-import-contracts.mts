/** Finds the contracts of the pieces a piece imports, and bounds how much of them a prompt shows. */

import { Option } from 'effect';
import type { Contract } from '../../protocol/index.mts';
import type { PieceImport } from '../survey/index.mts';
import { MAX_IMPORTED_BYTES } from './constants.mts';

/** Input of `readImportContracts`. `drafted` are the contracts drafted earlier in this run. */
type ReadImportContractsInput = {
  readonly contracts: readonly Contract[];
  readonly drafted: readonly Contract[];
  readonly imports: readonly PieceImport[];
};

/** The imported contracts a prompt shows in full, and the names of the ones past the bound. */
export type ImportContracts = { readonly more: readonly string[]; readonly shown: readonly Contract[] };

type FindContractInput = { readonly contracts: readonly Contract[]; readonly drafted: readonly Contract[]; readonly link: PieceImport };

/** A drafted contract governs exactly its piece, so the piece's path is one of its files or the folder above them. */
function findContract({ contracts, drafted, link }: FindContractInput): Option.Option<Contract> {
  if ('contract' in link) {
    const named = contracts.find((contract) => contract.name === link.contract);

    return Option.fromUndefinedOr(named);
  }

  const { piece } = link;
  const prefix = `${piece}/`;

  const found = drafted.find((contract) =>
    contract.governed.some((file) => file === piece || file.startsWith(prefix)),
  );

  return Option.fromUndefinedOr(found);
}

type SelectFittingInput = { readonly contracts: Iterable<Contract> };

/** Keeps contracts in order while their documents fit the bound, and names the rest. */
function selectFitting({ contracts }: SelectFittingInput): ImportContracts {
  const shown: Contract[] = [];
  const more: string[] = [];
  let used = 0;

  for (const contract of contracts) {
    used += contract.document.length;

    if (used <= MAX_IMPORTED_BYTES) {
      shown.push(contract);
    } else {
      more.push(contract.name);
    }
  }

  return { more, shown };
}

/** Every imported contract once, in import order. A piece that got no contract is left out. */
export function readImportContracts({ contracts, drafted, imports }: ReadImportContractsInput): ImportContracts {
  const found = imports.flatMap((link) => {
    const contract = findContract({ contracts, drafted, link });

    return Option.toArray(contract);
  });

  const entries = found.map((contract): readonly [string, Contract] => [contract.name, contract]);
  const namedContracts = new Map(entries);
  const distinct = namedContracts.values();

  return selectFitting({ contracts: distinct });
}
