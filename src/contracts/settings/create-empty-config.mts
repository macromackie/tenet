/** Creating an empty `tenet.toml` configuration. */
import { Option } from 'effect';
import type { BudgetConfig, Config, Fixed, ModelsConfig, PackConfig } from './types.mts';

/** Returns the empty `Config`, matching a missing or empty `tenet.toml`. */
export function createEmptyConfig(): Config {
  return {
    budget: Option.none<BudgetConfig>(),
    exempt: [],
    fixed: Option.none<Fixed>(),
    models: Option.none<ModelsConfig>(),
    pack: Option.none<PackConfig>(),
  };
}
