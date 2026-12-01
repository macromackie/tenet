/** Orders contracts by how much of a path they govern. */

import type { Contract } from '../../protocol/index.mts';

/** Input of `rankContracts`. `files` are the project files of the required path, if one was given. */
type RankContractsInput = { readonly contracts: readonly Contract[]; readonly files: readonly string[] };

type CountGovernedInput = { readonly contract: Contract; readonly files: ReadonlySet<string> };

function countGoverned({ contract, files }: CountGovernedInput): number {
  return contract.governed.filter((path) => files.has(path)).length;
}

/** Contracts that govern more files of the path come first, and ties keep name order. */
export function rankContracts({ contracts, files }: RankContractsInput): readonly Contract[] {
  const namedFiles = new Set(files);
  const counted = contracts.map((contract) => ({ contract, count: countGoverned({ contract, files: namedFiles }) }));


  // oxlint-disable-next-line max-params -- Array sorting hands its comparator two entries. Names sort in code unit order, then a stable sort by count.
  const byName = counted.toSorted((left, right) => Number(left.contract.name > right.contract.name) - Number(left.contract.name < right.contract.name));

  // oxlint-disable-next-line max-params -- Array sorting hands its comparator two entries. Names sort in code unit order, then a stable sort by count.
  const sorted = byName.toSorted((left, right) => right.count - left.count);

  return sorted.map((entry) => entry.contract);
}
