/** Types representing selected contracts and parsed command targets. */
import type { Option } from 'effect';

/** Contracts selected for a `check`, along with the git base and changed paths when compared against git. */
export type Selection = Readonly<{
  base: Option.Option<string>;
  changed: readonly string[];
  names: ReadonlySet<string>;
}>;

/** Parsed command targets: contract names and root-relative paths. */
export type Targets = Readonly<{
  names: ReadonlySet<string>;
  paths: readonly string[];
}>;
