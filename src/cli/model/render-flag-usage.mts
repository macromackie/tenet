/** Renders a flag's usage syntax from the command model. */
import type { FlagSpec } from './types.mts';

/** Input of `renderFlagUsage`. */
type RenderFlagUsageInput = Readonly<{ flag: FlagSpec }>;

/** Renders a flag's usage syntax, such as `--budget <dollars>`, `--time-limit <seconds>`, or `--all`. */
export function renderFlagUsage({ flag }: RenderFlagUsageInput): string {
  if (flag.kind === 'dollars') {
    return `--${flag.name} <dollars>`;
  }

  if (flag.kind === 'seconds') {
    return `--${flag.name} <seconds>`;
  }

  return `--${flag.name}`;
}
