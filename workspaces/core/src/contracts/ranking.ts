import { compileScope } from "./scope.ts";
import type { Contract } from "./policy.ts";
import { compare } from "./validate.ts";

type Rank = {
  contract: Contract;
  exact: boolean;
  prefix: number;
  wildcards: number;
  depth: number;
  broad: boolean;
};

export function specificity(a: Rank, b: Rank) {
  return (
    Number(b.exact) - Number(a.exact) ||
    b.prefix - a.prefix ||
    a.wildcards - b.wildcards ||
    b.depth - a.depth
  );
}

function order(a: Rank, b: Rank) {
  return Number(a.broad) - Number(b.broad) || specificity(a, b);
}

function defaultPattern(glob: string) {
  return /^(?:\*\*\/)?(?:\*\*?|\*\.(?:[cm]?[jt]sx?|pyi?|rs|go|\{[\w,]+\}))$/u.test(glob);
}

function best(contract: Contract, path: string) {
  const scope = compileScope(contract);
  if (!scope.matches(path)) return;
  let result: Rank | undefined;
  for (const pattern of scope.patterns) {
    if (pattern.kind === "exclude" || !pattern.matches(path)) continue;
    const { glob, prefix } = pattern;
    const wildcards = glob.split("/").filter((part) => /[*?{[]/u.test(part)).length;
    const rank = {
      contract,
      exact: !wildcards && path === prefix,
      prefix: prefix.lastIndexOf("/") + 1,
      wildcards,
      depth: contract.root ? contract.root.split("/").length : 0,
      broad: defaultPattern(glob),
    };
    if (!result || order(rank, result) < 0) result = rank;
  }
  return result;
}

export function rankContracts({
  contracts,
  path,
}: {
  contracts: readonly Contract[];
  path: string;
}) {
  const matches: Rank[] = [];
  for (const contract of contracts) {
    const rank = best(contract, path);
    if (rank) matches.push(rank);
  }
  matches.sort((a, b) => order(a, b) || compare(a.contract.id, b.contract.id));
  const localContracts: string[] = [];
  const defaultContracts: string[] = [];
  for (const { contract, broad } of matches) {
    if (broad) defaultContracts.push(contract.id);
    else if (localContracts.length < 5) localContracts.push(contract.id);
  }
  return { matches, localContracts, defaultContracts };
}
