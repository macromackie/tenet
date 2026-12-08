/** Reloading all contracts from disk for an opened project context. */
import type { Result } from 'effect';
import { type ContractProblem, type ProjectInventory, readProjectContracts } from '../../contracts/index.mts';
import type { ProjectContext } from './types.mts';

/** Input of `reloadProjectContracts`. */
type ReloadProjectContractsInput = Readonly<{ context: ProjectContext }>;

/** Reloads contracts from disk for an opened context. */
export async function reloadProjectContracts({
  context,
}: ReloadProjectContractsInput): Promise<Result.Result<ProjectInventory, ContractProblem>> {
  return await readProjectContracts({ exemptions: context.exempt, project: context.project });
}
