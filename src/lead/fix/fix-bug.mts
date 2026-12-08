import { Option, Result } from 'effect';
import type { Case, Contract, Decision, Edit } from '../../protocol/index.mts';
import { trimOutput } from '../find/index.mts';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import type { FixContext, FixOutcome, FixTarget, KeptFix, Patch } from './types.mts';
import { writePatch } from './write-patch.mts';

/** How many patches the lead may write for one bug before the bug is dropped. */
const MAX_PATCH_ATTEMPTS = 3;

/** Input of `fixBug`. `kept` are the fixes kept earlier in the run, which this one is written on top of. */
type FixBugInput = { readonly context: FixContext; readonly kept: readonly KeptFix[]; readonly target: FixTarget };

type FilterScopedEditsInput = { readonly contract: Contract; readonly edits: readonly Edit[] };
type ReadHoldingInput = { readonly contract: Contract; readonly decisions: readonly Decision[] };

type CheckKeeperInput = {
  readonly context: FixContext;
  readonly contract: Contract;
  readonly diff: string;
  readonly edits: readonly Edit[];
  readonly summary: string;
};

type AcceptPatchInput = {
  readonly context: FixContext;
  readonly diff: string;
  readonly edits: readonly Edit[];
  readonly summary: string;
  readonly touched: readonly string[];
};

type CheckSuiteInput = Pick<AcceptPatchInput, 'context' | 'edits'>;
type TryPatchInput = { readonly context: FixContext; readonly keptEdits: readonly Edit[]; readonly patch: Patch };
type RunAttemptInput = FixBugInput & { readonly feedback: readonly string[]; readonly keptDiff: string };
type ReadKeptDiffInput = Omit<FixBugInput, 'target'>;
type Attempt = { readonly costUsd: number; readonly outcome: Result.Result<FixOutcome, string> };

/**
 * The edits as a case of this contract takes them: only those inside its scope, with paths relative to the scope.
 * A contract governs only files in its scope, so the edits it leaves out touch no file it governs.
 */
function filterScopedEdits({ contract, edits }: FilterScopedEditsInput): readonly Edit[] {
  if (contract.scope.length === 0) {
    return edits;
  }

  const prefix = `${contract.scope}/`;
  const inside = edits.filter((edit) => edit.path.startsWith(prefix));

  return inside.map((edit) => ({ ...edit, path: edit.path.slice(prefix.length) }));
}

/** Every clause must hold. The first one that does not, or that has no decision, gives the reason. */
function readHolding({ contract, decisions }: ReadHoldingInput): Result.Result<void, string> {
  for (const { id } of contract.clauses) {
    const decision = decisions.find((found) => found.clause === id);

    if (decision === undefined) {
      return Result.fail(`the keeper of ${contract.name} gave no decision on ${id}`);
    }

    if (decision.state !== 'holds') {
      return Result.fail(`the keeper of ${contract.name} finds ${id} ${decision.state}: ${decision.why}`);
    }
  }

  return Result.void;
}

/**
 * Asks one affected contract's keeper to check every clause on the patched view of the project. Nothing is written
 * to the project. Every clause must hold. A clause the keeper leaves unverified rejects the patch with its reason.
 */
async function checkKeeper({ context, contract, diff, edits, summary }: CheckKeeperInput): Promise<Result.Result<void, string>> {
  const keeper = context.readKeeper({ contract: contract.name });
  const scoped = filterScopedEdits({ contract, edits });
  const patchCase: Case = { edits: scoped, expected: 'holds', kind: 'fix', name: 'patch', why: summary };
  const clauses = contract.clauses.map((clause) => clause.id);
  const decisions = await keeper.check({ clauses, diff, failures: [], tree: { case: patchCase, root: context.root } });

  return readHolding({ contract, decisions });
}

/** Runs the fixed suite on the edits, when one is configured. */
async function checkSuite({ context, edits }: CheckSuiteInput): Promise<Result.Result<void, string>> {
  if (Option.isNone(context.runSuite)) {
    return Result.void;
  }

  const suite = await context.runSuite.value({ edits });

  if (!suite.hasPassed) {
    const tail = trimOutput({ text: suite.output });

    return Result.fail(`the fixed suite fails with the patch: ${tail}`);
  }

  return Result.void;
}

/**
 * Keeps a patch only when the keeper of every contract that governs a touched file finds all its clauses holding on
 * the patched view, and the fixed suite passes on it. Returns the names of the contracts that accepted it, or the
 * first rejection's reason.
 */
async function acceptPatch({ context, diff, edits, summary, touched }: AcceptPatchInput): Promise<Result.Result<readonly string[], string>> {
  const affected = context.contracts.filter((contract) => contract.governed.some((path) => touched.includes(path)));

  for (const contract of affected) {
    // oxlint-disable-next-line no-await-in-loop -- Keepers are asked in contract order, and the first rejection ends the check.
    const checked = await checkKeeper({ context, contract, diff, edits, summary });

    if (Result.isFailure(checked)) {
      return Result.fail(checked.failure);
    }
  }

  const suite = await checkSuite({ context, edits });
  const names = affected.map((contract) => contract.name);

  return Result.map(suite, () => names);
}

/**
 * Applies the patch on top of the kept fixes in memory, then asks for acceptance. A patch whose edits no longer apply
 * on top of the kept fixes is rejected with that reason, so the lead can write it again against the patched text.
 */
async function tryPatch({ context, keptEdits, patch }: TryPatchInput): Promise<Result.Result<readonly string[], string>> {
  const edits = [...keptEdits, ...patch.edits];
  const applied = await applyPatchEdits({ edits, root: context.root });

  if (Result.isFailure(applied)) {
    return Result.fail(`the patch does not apply on top of the fixes kept so far: ${applied.failure}`);
  }

  const diff = buildUnifiedDiff({ files: applied.success });
  const paths = patch.edits.map((edit) => edit.path);
  const touched = [...new Set(paths)];

  return await acceptPatch({ context, diff, edits, summary: patch.summary, touched });
}

/** One attempt: write a patch, then try it. A finished outcome is a success, and a rejection's reason is a failure to retry on. */
async function runAttempt({ context, feedback, kept, keptDiff, target }: RunAttemptInput): Promise<Attempt> {
  const written = await writePatch({ context, feedback, kept: keptDiff, target });
  const { costUsd } = written;

  if (Result.isFailure(written.patch)) {
    return { costUsd, outcome: Result.succeed({ costUsd, kind: 'dropped', reason: `the patch job failed: ${written.patch.failure}` }) };
  }

  const patch = written.patch.success;

  if (patch.edits.length === 0) {
    return { costUsd, outcome: Result.succeed({ costUsd, kind: 'dropped', reason: `no fix: ${patch.summary}` }) };
  }

  const keptEdits = kept.flatMap((fix) => fix.edits);
  const accepted = await tryPatch({ context, keptEdits, patch });

  return { costUsd, outcome: Result.map(accepted, (acceptedBy) => ({ costUsd, fix: { ...patch, acceptedBy, covered: [], target }, kind: 'kept' })) };
}

/** The diff of the fixes kept so far, shown to the lead so it writes on top of them. */
async function readKeptDiff({ context, kept }: ReadKeptDiffInput): Promise<string> {
  const edits = kept.flatMap((fix) => fix.edits);
  const applied = await applyPatchEdits({ edits, root: context.root });

  if (Result.isFailure(applied)) {
    return '';
  }

  return buildUnifiedDiff({ files: applied.success });
}

/**
 * Fixes one bug: the lead writes a patch, and on rejection writes again with the rejecting keeper's reason or the
 * suite's output tail, up to `MAX_PATCH_ATTEMPTS` patches. An empty patch or a failed job drops the bug at once.
 */
// ast-grep-ignore: function-verbs-typescript -- The lead's brief names the fix loop's steps `fixBug` and `fixTargets`.
export async function fixBug(input: FixBugInput): Promise<FixOutcome> {
  const keptDiff = await readKeptDiff(input);
  const feedback: string[] = [];
  let costUsd = 0;

  while (feedback.length < MAX_PATCH_ATTEMPTS) {
    // oxlint-disable-next-line no-await-in-loop -- Attempts run in turn, because each one learns from the rejection before it.
    const attempt = await runAttempt({ ...input, feedback, keptDiff });

    costUsd += attempt.costUsd;

    if (Result.isSuccess(attempt.outcome)) {
      return { ...attempt.outcome.success, costUsd };
    }

    feedback.push(attempt.outcome.failure);
  }

  return { costUsd, kind: 'dropped', reason: `every patch was rejected; the last one because ${feedback.at(-1) ?? 'of nothing'}` };
}
