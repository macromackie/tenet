import type { Emit } from '../../protocol/index.mts';
import { buildPatchEvents } from './build-patch-events.mts';
import { dropFailingFixes } from './drop-failing-fixes.mts';
import { fixBug } from './fix-bug.mts';
import type { FixContext, FixReport, FixTarget } from './types.mts';

/** Input of `fixTargets`. */
type FixTargetsInput = { readonly context: FixContext; readonly emit: Emit; readonly targets: readonly FixTarget[] };

type RunFixesInTurnInput = Omit<FixTargetsInput, 'emit'>;

/** Input of `settleTarget`. `report` holds the outcomes of the targets before this one. */
type SettleTargetInput = { readonly context: FixContext; readonly report: FixReport; readonly target: FixTarget };

/**
 * Fixes one target on top of the kept fixes, and returns the report with its outcome. A target whose contract accepted
 * a kept fix needs no patch: that keeper found every clause holding on it, so the target joins that fix's `covered`.
 */
async function settleTarget({ context, report, target }: SettleTargetInput): Promise<FixReport> {
  const { costUsd, dropped, kept } = report;
  const covering = kept.find((fix) => fix.acceptedBy.includes(target.contract.name));

  if (covering !== undefined) {
    const index = kept.indexOf(covering);

    return { ...report, kept: kept.with(index, { ...covering, covered: [...covering.covered, target] }) };
  }

  const outcome = await fixBug({ context, kept, target });
  const total = costUsd + outcome.costUsd;

  if (outcome.kind === 'kept') {
    return { costUsd: total, dropped, kept: [...kept, outcome.fix] };
  }

  return { costUsd: total, dropped: [...dropped, { reason: outcome.reason, target }], kept };
}

/** Fixes each target in turn, and sorts the outcomes into kept and dropped. */
async function runFixesInTurn({ context, targets }: RunFixesInTurnInput): Promise<FixReport> {
  let report: FixReport = { costUsd: 0, dropped: [], kept: [] };

  for (const target of targets) {
    // oxlint-disable-next-line no-await-in-loop -- Bugs are fixed in turn, because each patch is written on top of the fixes kept before it.
    report = await settleTarget({ context, report, target });
  }

  return report;
}

/**
 * Fixes each target in turn, each patch written on top of the fixes kept before it. At the end the fixed suite runs
 * once more on every kept fix, and fixes are dropped last first until it passes. Then one `patch` event is emitted for
 * each kept fix. No kept fix emits nothing and is a success.
 */
// ast-grep-ignore: function-verbs-typescript -- The lead's brief names the fix loop's steps `fixBug` and `fixTargets`.
export async function fixTargets({ context, emit, targets }: FixTargetsInput): Promise<FixReport> {
  const fixed = await runFixesInTurn({ context, targets });
  const end = await dropFailingFixes({ context, kept: fixed.kept });
  const events = await buildPatchEvents({ kept: end.kept, root: context.root });

  for (const event of events) {
    emit(event);
  }

  return { costUsd: fixed.costUsd, dropped: [...fixed.dropped, ...end.dropped], kept: end.kept };
}
