/** Finding a contract by name in a project context's loaded inventory. */
import { Option } from 'effect';
import type { Contract } from '../../contracts/index.mts';
import type { ProjectContext } from './types.mts';

/** Input of `findContextContract`. */
type FindContextContractInput = Readonly<{ context: ProjectContext; name: string }>;

/** Finds a contract by name in the context's loaded inventory. */
export function findContextContract({ context, name }: FindContextContractInput): Option.Option<Contract> {
  const found = context.loaded.contracts.find((contract) => contract.name === name);

  return Option.fromUndefinedOr(found);
}
