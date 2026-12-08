/** Selecting which contracts `tenet check` considers from targets, `--all`, and git changes. */
import { Option, Result } from 'effect';
import {
  compileGoverns,
  type Contract,
  listProjectGovernedFiles,
  type ProjectInventory,
} from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import { type ProjectContext, showStateDirectory } from '../context/index.mts';
import { findGitChanges, type GitChanges } from '../find-git-changes.mts';
import { hasGovernedFileUnderTargets } from './has-governed-file.mts';
import { readTargets } from './read-targets.mts';
import type { Selection, Targets } from './types.mts';

/** Input of `selectContracts`. */
type SelectContractsInput = Readonly<{
  context: ProjectContext;
  includeAll: boolean;
  loaded: ProjectInventory;
  targets: readonly string[];
}>;

type ContractOnlyInput = Readonly<{ contract: Contract }>;

type IsTouchedInput = Readonly<{
  changed: readonly string[];
  context: ProjectContext;
  contract: Contract;
  statePrefix: string;
}>;

type IsContractSelectedInput = Readonly<{
  changes: Option.Option<GitChanges>;
  context: ProjectContext;
  contract: Contract;
  read: Targets;
  statePrefix: string;
  targets: readonly string[];
}>;

type FilterContractsInput = Readonly<{
  changes: Option.Option<GitChanges>;
  context: ProjectContext;
  loaded: ProjectInventory;
  read: Targets;
  targets: readonly string[];
}>;

type ReadChangesInput = Readonly<{ context: ProjectContext; includeAll: boolean }>;

function readPackOption({ contract }: ContractOnlyInput): Option.Option<string> {
  if (contract.pack === null) {
    return Option.none();
  }

  return Option.some(contract.name);
}

function isContractTouched({ changed, context, contract, statePrefix }: IsTouchedInput): boolean {
  const ownPrefix = `${contract.dir}/`;

  if (changed.some((path) => path.startsWith(ownPrefix))) {
    return true;
  }

  const outside = changed.filter((path) => !path.startsWith(statePrefix));
  const governs = compileGoverns({ globs: contract.governs });

  if (Result.isFailure(governs)) {
    return false;
  }

  const packContract = readPackOption({ contract });

  const matched = listProjectGovernedFiles({
    exemptions: context.exempt,
    files: outside,
    governs: governs.success,
    packContract,
    scope: contract.scope,
  });

  return matched.length > 0;
}

async function readGitChangesForCheck({ context, includeAll }: ReadChangesInput): Promise<Option.Option<GitChanges>> {
  if (includeAll) {
    return Option.none();
  }

  const { baseRef } = context.environment;

  if (baseRef === undefined) {
    return await findGitChanges({ root: context.project.root });
  }

  return await findGitChanges({ pullRequest: baseRef, root: context.project.root });
}

function isContractSelected({
  changes,
  context,
  contract,
  read,
  statePrefix,
  targets,
}: IsContractSelectedInput): boolean {
  if (read.names.has(contract.name)) {
    return true;
  }

  const matchesTarget = targets.length === 0 || hasGovernedFileUnderTargets({ contract, targets: read });

  if (!matchesTarget) {
    return false;
  }

  if (Option.isNone(changes)) {
    return true;
  }

  return isContractTouched({ changed: changes.value.paths, context, contract, statePrefix });
}

function listSelectedNames({ changes, context, loaded, read, targets }: FilterContractsInput): ReadonlySet<string> {
  const stateDir = showStateDirectory({ context });
  const statePrefix = `${stateDir}/`;

  const selected = loaded.contracts
    .filter((contract) => isContractSelected({ changes, context, contract, read, statePrefix, targets }))
    .map((contract) => contract.name);

  return new Set(selected);
}

/** Selects which contracts `tenet check` considers based on targets, `--all`, and git changes since the base commit. */
export async function selectContracts({
  context,
  includeAll,
  loaded,
  targets,
}: SelectContractsInput): Promise<Result.Result<Selection, Failure>> {
  const parsed = await readTargets({ context, loaded, targets });

  if (Result.isFailure(parsed)) {
    return Result.fail(parsed.failure);
  }

  const changes = await readGitChangesForCheck({ context, includeAll });
  const names = listSelectedNames({ changes, context, loaded, read: parsed.success, targets });

  if (Option.isSome(changes)) {
    const base = Option.some(changes.value.base);

    return Result.succeed({ base, changed: changes.value.paths, names });
  }

  const noBase = Option.none<string>();

  return Result.succeed({ base: noBase, changed: [], names });
}
