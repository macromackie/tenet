/** The keeper of a contract, when a model request may start. */
import { Option } from 'effect';
import type { Keeper } from '../../protocol/index.mts';
import type { Ports } from './types.mts';

/** Input of `readReadyKeeper`. */
type ReadReadyKeeperInput = { readonly name: string; readonly ports: Ports };

/** The keeper of the named contract. None without models, once the budget is spent, or when it has no keeper. */
export function readReadyKeeper({ name, ports }: ReadReadyKeeperInput): Option.Option<Keeper> {
  const ready = Option.filter(ports.models, (models) => !models.budget.isSpent());

  return Option.flatMap(ready, (models) => {
    const keeper = models.keepers.get(name);

    return Option.fromUndefinedOr(keeper);
  });
}
