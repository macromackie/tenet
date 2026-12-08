/** Sorting discovered contracts by `(depth, scope, name, dir)`, reporting duplicate names, and sorting problems. */
import { Buffer } from 'node:buffer';
import { Option } from 'effect';
import { CONTRACT_FILE } from '../document/index.mts';
import {
  attachHelp,
  attachLocation,
  type Contract,
  type ContractProblem,
  createProblem,
  splitLines,
} from '../vocabulary/index.mts';

/** Input of `sortAndDeduplicateContracts`. */
type SortContractsInput = Readonly<{
  contracts: readonly Contract[];
  problems: readonly ContractProblem[];
}>;

/** Sorted, unique-name contracts and sorted problems. */
export type SortedContracts = Readonly<{
  contracts: readonly Contract[];
  problems: readonly ContractProblem[];
}>;

type CompareTextInput = Readonly<{ left: string; right: string }>;
type CompareContractsInput = Readonly<{ left: Contract; right: Contract }>;
type CompareProblemsInput = Readonly<{ left: ContractProblem; right: ContractProblem }>;
type ScopeDepthInput = Readonly<{ scope: string }>;
type NameLineInput = Readonly<{ document: string }>;
type DuplicateInput = Readonly<{ contract: Contract }>;

function compareUtf8({ left, right }: CompareTextInput): number {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);

  return Buffer.compare(leftBytes, rightBytes);
}

function countScopeDepth({ scope }: ScopeDepthInput): number {
  if (scope.length === 0) {
    return 0;
  }

  return scope.split('/').length;
}

function compareContracts({ left, right }: CompareContractsInput): number {
  const depthDiff = countScopeDepth({ scope: left.scope }) - countScopeDepth({ scope: right.scope });

  if (depthDiff !== 0) {
    return depthDiff;
  }

  const scopeDiff = compareUtf8({ left: left.scope, right: right.scope });

  if (scopeDiff !== 0) {
    return scopeDiff;
  }

  const nameDiff = compareUtf8({ left: left.name, right: right.name });

  if (nameDiff !== 0) {
    return nameDiff;
  }

  return compareUtf8({ left: left.dir, right: right.dir });
}

function compareProblems({ left, right }: CompareProblemsInput): number {
  const pathDiff = compareUtf8({ left: left.path, right: right.path });

  if (pathDiff !== 0) {
    return pathDiff;
  }

  const leftLine = Option.getOrElse(left.line, () => 0);
  const rightLine = Option.getOrElse(right.line, () => 0);

  return leftLine - rightLine;
}

function findNameLine({ document }: NameLineInput): number {
  const lines = splitLines({ text: document });
  const found = lines.find((line) => line.text.startsWith('name:'));

  return found?.number ?? 1;
}

function buildDuplicateNameProblem({ contract }: DuplicateInput): ContractProblem {
  const path = `${contract.dir}/${CONTRACT_FILE}`;
  const quoted = JSON.stringify(contract.name);
  const base = createProblem({ message: `the name ${quoted} is used by another contract`, path });
  const line = findNameLine({ document: contract.document });
  const noColumn = Option.none<number>();
  const located = attachLocation({ column: noColumn, line, problem: base });

  return attachHelp({
    help: 'Rename one of the two contracts; `tenet ask <name>` needs one keeper per name.',
    problem: located,
  });
}

function deduplicateOrdered({ contracts, problems }: SortContractsInput): SortedContracts {
  const seenNames = new Set<string>();
  const kept: Contract[] = [];
  const collected: ContractProblem[] = [...problems];

  for (const contract of contracts) {
    if (seenNames.has(contract.name)) {
      const problem = buildDuplicateNameProblem({ contract });

      collected.push(problem);
    } else {
      seenNames.add(contract.name);
      kept.push(contract);
    }
  }

  return { contracts: kept, problems: collected };
}

/** Sorts contracts by scope depth/scope/name/dir, rejects duplicate names as problems, and sorts all problems. */
export function sortAndDeduplicateContracts({ contracts, problems }: SortContractsInput): SortedContracts {
  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const ordered = contracts.toSorted((left, right) => compareContracts({ left, right }));
  const checked = deduplicateOrdered({ contracts: ordered, problems });
  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const sortedProblems = checked.problems.toSorted((left, right) => compareProblems({ left, right }));

  return { contracts: checked.contracts, problems: sortedProblems };
}
