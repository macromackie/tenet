import { Option, Result } from 'effect';
import { hashBytes } from '../../cases/index.mts';
import type { Emit, Event } from '../../protocol/index.mts';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import { fixBug } from './fix-bug.mts';
import { isTargetCovered } from './is-target-covered.mts';
import { readTargetKey } from './read-target-key.mts';
import type { DroppedFix, FixContext, FixReport, FixTarget, KeptFix, PatchedFiles, RunFixedSuite } from './types.mts';

/** Input of `fixTargets`. */
type FixTargetsInput = { readonly context: FixContext; readonly emit: Emit; readonly targets: readonly FixTarget[] };

type RunFixesInTurnInput = Omit<FixTargetsInput, 'emit'>;

type SettleTargetInput = {
  readonly context: FixContext;
  readonly fixedTargets: ReadonlySet<string>;
  readonly report: FixReport;
  readonly target: FixTarget;
  readonly unfixedTargets: ReadonlySet<string>;
};

type SettledTarget = { readonly isFixed: boolean; readonly report: FixReport };
type DropFailingFixesInput = { readonly context: FixContext; readonly kept: readonly KeptFix[] };
type DroppedAtEnd = { readonly dropped: readonly DroppedFix[]; readonly kept: readonly KeptFix[] };
type DropUntilPassingInput = { readonly kept: readonly KeptFix[]; readonly runSuite: RunFixedSuite };
type BuildPatchEventsInput = { readonly kept: readonly KeptFix[]; readonly root: string };
type BuildFixEventInput = { readonly files: PatchedFiles; readonly fix: KeptFix };

const END_SUITE_REASON = 'the fixed suite failed with every kept fix applied, and this was the last one kept';

/** The hash of a file's text, as the contract format hashes file bytes. */
function hashText(text: string): string {
  const bytes = Buffer.from(text, 'utf-8');

  return hashBytes({ bytes });
}

/** The `patch` event of one fix: each file it touches with its new content and the hash of the text it was made from. */
function buildFixEvent({ files, fix }: BuildFixEventInput): Event {
  const touched = [...files].filter(([path]) => fix.edits.some((edit) => edit.path === path));
  const ownFiles: PatchedFiles = new Map(touched);
  const patched = touched.map(([path, file]) => ({ content: file.after, original: hashText(file.before), path }));
  const targets = [fix.target, ...fix.covered];
  const fixes = targets.map((target) => ({ clause: target.clause.id, contract: target.contract.name }));
  const diff = buildUnifiedDiff({ files: ownFiles });

  return { accepted_by: fix.acceptedBy, diff, event: 'patch', files: patched, fixes };
}

/** The files as the next fix starts from them: each one's text before is the text the earlier fixes left. */
function buildRebasedFiles(files: PatchedFiles): PatchedFiles {
  const entries = [...files].map(([path, file]) => [path, { after: file.after, before: file.after }] as const);

  return new Map(entries);
}

/**
 * Builds one `patch` event per kept fix, in order. Each fix is applied on top of the ones before it, so a file two
 * fixes touch appears in both, and the second's `original` is the hash of the text the first left.
 */
async function buildPatchEvents({ kept, root }: BuildPatchEventsInput): Promise<readonly Event[]> {
  const events: Event[] = [];
  let baseFiles: PatchedFiles = new Map();

  for (const fix of kept) {
    const rebasedFiles = buildRebasedFiles(baseFiles);

    // oxlint-disable-next-line no-await-in-loop -- Each fix is applied to the text the fixes before it left.
    const applied = await applyPatchEdits({ base: rebasedFiles, edits: fix.edits, root });
    const files = Result.getOrThrow(applied);
    const event = buildFixEvent({ files, fix });

    events.push(event);

    baseFiles = files;
  }

  return events;
}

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
 * Runs the fixed suite once more when multiple fixes were kept together, and while it fails drops kept fixes one at a
 * time, the last kept first, until it passes or none is left. A single kept fix already passed the fixed suite in
 * `acceptPatch`, and without a suite every fix stays.
 */
async function dropFailingFixes({ context, kept }: DropFailingFixesInput): Promise<DroppedAtEnd> {
  if (kept.length <= 1 || Option.isNone(context.runSuite)) {
    return { dropped: [], kept };
  }

  return await dropUntilPassing({ kept, runSuite: context.runSuite.value });
}

type TryCoveringFixInput = Omit<SettleTargetInput, 'fixedTargets' | 'unfixedTargets'>;

async function tryCoveringFix({ context, report, target }: TryCoveringFixInput): Promise<Option.Option<SettledTarget>> {
  const { kept } = report;
  const covering = kept.findLast((fix) => fix.acceptedBy.includes(target.contract.name));

  if (covering === undefined) {
    return Option.none();
  }

  const covered = await isTargetCovered({ context, kept, target });

  if (!covered) {
    return Option.none();
  }

  const index = kept.indexOf(covering);
  const updatedKept = kept.with(index, { ...covering, covered: [...covering.covered, target] });

  return Option.some({ isFixed: true, report: { ...report, kept: updatedKept } });
}

/**
 * Fixes one target on top of the kept fixes, and returns the report with its outcome. When a previously kept fix
 * touched `target.contract`, verifies whether `target` already holds on the kept edits before assuming it is covered;
 * if it still fails, writes a separate patch for `target` on top of the kept fixes.
 */
async function settleTarget({ context, fixedTargets, report, target, unfixedTargets }: SettleTargetInput): Promise<SettledTarget> {
  const covered = await tryCoveringFix({ context, report, target });

  if (Option.isSome(covered)) {
    return covered.value;
  }

  const { costUsd, dropped, kept } = report;
  const outcome = await fixBug({ context, fixedTargets, kept, target, unfixedTargets });
  const total = costUsd + outcome.costUsd;

  if (outcome.kind === 'kept') {
    return { isFixed: true, report: { costUsd: total, dropped, kept: [...kept, outcome.fix] } };
  }

  return { isFixed: false, report: { costUsd: total, dropped: [...dropped, { reason: outcome.reason, target }], kept } };
}

type AdvanceFixedSetsInput = Readonly<{
  fixedTargets: ReadonlySet<string>;
  target: FixTarget;
  unfixedTargets: ReadonlySet<string>;
}>;

type TargetSets = Readonly<{ fixedTargets: ReadonlySet<string>; unfixedTargets: ReadonlySet<string> }>;

function advanceFixedSets({ fixedTargets, target, unfixedTargets }: AdvanceFixedSetsInput): TargetSets {
  const key = readTargetKey({ clause: target.clause.id, contract: target.contract.name });
  const nextUnfixedTargets = new Set(unfixedTargets);
  const nextFixedTargets = new Set(fixedTargets);

  nextUnfixedTargets.delete(key);
  nextFixedTargets.add(key);

  return { fixedTargets: nextFixedTargets, unfixedTargets: nextUnfixedTargets };
}

/** Fixes each target in turn, and sorts the outcomes into kept and dropped. */
async function runFixesInTurn({ context, targets }: RunFixesInTurnInput): Promise<FixReport> {
  let report: FixReport = { costUsd: 0, dropped: [], kept: [] };
  const targetKeys = targets.map((target) => readTargetKey({ clause: target.clause.id, contract: target.contract.name }));
  let sets: TargetSets = { fixedTargets: new Set(), unfixedTargets: new Set(targetKeys) };

  for (const target of targets) {
    // oxlint-disable-next-line no-await-in-loop -- Bugs are fixed in turn, because each patch is written on top of the fixes kept before it.
    const { isFixed, report: nextReport } = await settleTarget({ ...sets, context, report, target });

    report = nextReport;

    if (isFixed) {
      sets = advanceFixedSets({ ...sets, target });
    }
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
