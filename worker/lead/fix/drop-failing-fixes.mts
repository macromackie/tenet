import { Option } from 'effect';
import { END_SUITE_REASON } from './constants.mts';
import type { DroppedFix, FixContext, KeptFix, RunFixedSuite } from './types.mts';

/** Input of `dropFailingFixes`. */
type DropFailingFixesInput = { readonly context: FixContext; readonly kept: readonly KeptFix[] };

/** The fixes that stay, and the ones dropped at the end. */
type DroppedAtEnd = { readonly dropped: readonly DroppedFix[]; readonly kept: readonly KeptFix[] };

type DropUntilPassingInput = { readonly kept: readonly KeptFix[]; readonly runSuite: RunFixedSuite };

/** Drops the last kept fix while the suite fails on every fix that stays. */
async function dropUntilPassing({ kept, runSuite }: DropUntilPassingInput): Promise<DroppedAtEnd> {
  const staying = [...kept];
  const popped: KeptFix[] = [];

  for (let last = staying.at(-1); last !== undefined; last = staying.at(-1)) {
    const edits = staying.flatMap((fix) => fix.edits);
    // oxlint-disable-next-line no-await-in-loop -- Each run decides whether one more fix is dropped.
    const suite = await runSuite({ edits });

    if (suite.hasPassed) {
      break;
    }

    staying.pop();
    popped.push(last);
  }

  // A dropped fix takes the targets it covered with it.
  return { dropped: popped.flatMap((fix) => [fix.target, ...fix.covered]).map((target) => ({ reason: END_SUITE_REASON, target })), kept: staying };
}

/**
 * Runs the fixed suite once more on every kept fix together, and while it fails drops kept fixes one at a time, the
 * last kept first, until it passes or none is left. Without a suite every fix stays.
 */
export async function dropFailingFixes({ context, kept }: DropFailingFixesInput): Promise<DroppedAtEnd> {
  if (Option.isNone(context.runSuite)) {
    return { dropped: [], kept };
  }

  return await dropUntilPassing({ kept, runSuite: context.runSuite.value });
}
