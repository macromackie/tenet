/** Builds a `Summary` with the given clause counts and zero elsewhere. */
import { createSummary, type Summary } from 'tenet/report';

/** Input of `buildCounts`. */
type BuildCountsInput = {
  readonly holds: number;
  readonly unverified: number;
  readonly violated: number;
};

/** Builds a `Summary` with `holds`, `violated`, and `unverified` counts and zero defaults elsewhere. */
export function buildCounts({ holds, unverified, violated }: BuildCountsInput): Summary {
  return { ...createSummary(), holds, unverified, violated };
}
