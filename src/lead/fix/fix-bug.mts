import { Option, Result } from 'effect';
import type { Contract, Edit } from '../../protocol/index.mts';
import { FIXED_SUITE_NAME, FIXED_SURFACE_NAME } from '../draft/index.mts';
import { trimOutput } from '../find/index.mts';
import { applyPatchEdits } from './apply-patch-edits.mts';
import { buildUnifiedDiff } from './build-unified-diff.mts';
import { readTargetKey } from './read-target-key.mts';
import type { FixContext, FixOutcome, FixTarget, KeptFix, Patch } from './types.mts';
import { verifyContractClauses } from './verify-contract.mts';
import { writePatch } from './write-patch.mts';

/** How many patches the lead may write for one bug before the bug is dropped. */
const MAX_PATCH_ATTEMPTS = 3;

/** Receipt settlement modes that represent previously verified, holding clauses. */
const SETTLED_MODES: ReadonlySet<string> = new Set(['reading', 'script']);

/** Input of `fixBug`. `kept` are the fixes kept earlier in the run, which this one is written on top of. */
type FixBugInput = {
  readonly context: FixContext;
  readonly fixedTargets?: ReadonlySet<string>;
  readonly kept: readonly KeptFix[];
  readonly target: FixTarget;
  readonly unfixedTargets?: ReadonlySet<string>;
};

type SelectClausesInput = {
  readonly contract: Contract;
  readonly fixedTargets: ReadonlySet<string>;
  readonly target: FixTarget;
  readonly unfixedTargets: ReadonlySet<string>;
};

type IsClauseSelectedInput = SelectClausesInput & {
  readonly clauseId: string;
  readonly receiptClauses?: NonNullable<Contract['receipt']>['clauses'];
};

type ReadAffectedContractsInput = {
  readonly contracts: readonly Contract[];
  readonly target: FixTarget;
  readonly touched: readonly string[];
};

type AcceptPatchInput = {
  readonly context: FixContext;
  readonly diff: string;
  readonly edits: readonly Edit[];
  readonly fixedTargets: ReadonlySet<string>;
  readonly summary: string;
  readonly target: FixTarget;
  readonly touched: readonly string[];
  readonly unfixedTargets: ReadonlySet<string>;
};

type CheckSuiteInput = Pick<AcceptPatchInput, 'context' | 'edits'>;

type TryPatchInput = {
  readonly context: FixContext;
  readonly fixedTargets: ReadonlySet<string>;
  readonly keptEdits: readonly Edit[];
  readonly patch: Patch;
  readonly target: FixTarget;
  readonly unfixedTargets: ReadonlySet<string>;
};

type RunAttemptInput = FixBugInput & { readonly feedback: readonly string[]; readonly keptDiff: string };
type ReadKeptDiffInput = Pick<FixBugInput, 'context' | 'kept'>;
type Attempt = { readonly costUsd: number; readonly outcome: Result.Result<FixOutcome, string> };

function isClauseSelected({ clauseId, contract, fixedTargets, receiptClauses, target, unfixedTargets }: IsClauseSelectedInput): boolean {
  if (contract.name === target.contract.name && clauseId === target.clause.id) {
    return true;
  }

  const key = readTargetKey({ clause: clauseId, contract: contract.name });

  if (fixedTargets.has(key)) {
    return true;
  }

  if (unfixedTargets.has(key)) {
    return false;
  }

  if (receiptClauses === undefined) {
    return true;
  }

  return SETTLED_MODES.has(receiptClauses[clauseId]?.settled_by ?? '');
}

/**
 * Picks which clauses of `contract` must hold for a patch targeting `target`:
 * - Always includes `target.clause.id` when `contract` is `target.contract`.
 * - Always re-checks sibling targets in `fixedTargets` that were fixed or covered earlier in the run.
 * - Excludes other still-unfixed sibling targets in `unfixedTargets` so independent bugs in the same contract
 *   never deadlock each other.
 * - Excludes unexamined clauses (`settled_by === 'none'` or absent from receipt) when `contract` carries a receipt,
 *   while keeping every previously settled holding clause (`script` or `reading`).
 */
function selectClausesToCheck({ contract, fixedTargets, target, unfixedTargets }: SelectClausesInput): readonly string[] {
  if (contract.name === FIXED_SURFACE_NAME) {
    return contract.clauses.map((clause) => clause.id);
  }

  const receiptClauses = contract.receipt?.clauses;

  return contract.clauses
    .filter((clause) => isClauseSelected({ clauseId: clause.id, contract, fixedTargets, ...(receiptClauses !== undefined && { receiptClauses }), target, unfixedTargets }))
    .map((clause) => clause.id);
}

/**
 * Every contract governing a touched path, plus `target.contract` (unless it is `fixed-surface`'s sibling
 * `fixed-suite`, which is checked by `checkSuite`) so editing an ungoverned helper never skips verifying `target`.
 */
function readAffectedContracts({ contracts, target, touched }: ReadAffectedContractsInput): readonly Contract[] {
  const matched = contracts.filter((contract) => contract.governed.some((path) => touched.includes(path)));

  if (target.contract.name === FIXED_SUITE_NAME || matched.some((contract) => contract.name === target.contract.name)) {
    return matched;
  }

  return [...matched, target.contract];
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
 * Keeps a patch only when every affected contract's selected clauses hold on the patched view (script-settled and
 * `fixed-surface` deterministically via `runChecks`, reading-settled via `keeper.check`) and the fixed suite passes
 * once deterministically via `checkSuite` (never via an LLM keeper).
 */
async function acceptPatch({ context, diff, edits, fixedTargets, summary, target, touched, unfixedTargets }: AcceptPatchInput): Promise<Result.Result<readonly string[], string>> {
  const affected = readAffectedContracts({ contracts: context.contracts, target, touched });
  const nonSuite = affected.filter((contract) => contract.name !== FIXED_SUITE_NAME);

  for (const contract of nonSuite) {
    const clauses = selectClausesToCheck({ contract, fixedTargets, target, unfixedTargets });
    // oxlint-disable-next-line no-await-in-loop -- Affected contracts are checked in order, and the first rejection ends the check.
    const checked = await verifyContractClauses({ clauses, context, contract, diff, edits, summary });

    if (Result.isFailure(checked)) {
      return Result.fail(checked.failure);
    }
  }

  const suite = await checkSuite({ context, edits });
  const names = affected.map((contract) => contract.name);

  return Result.map(suite, () => names);
}

/** Matches test directory and test file naming conventions across Python, JS/TS, Go, and Rust. */
const TEST_FILE_PATTERN = /(?:^|\/)(?:__tests__|tests?)\/|(?:^|\/)test_[^\/]+$|(?:\.(?:test|spec)|_test)\.[^\/]+$/v;

type CheckForbiddenTestEditInput = Readonly<{ contract: Contract; edits: readonly Edit[] }>;

/** Fails when `edits` modifies a test file that `contract` does not govern. */
function checkForbiddenTestEdit({ contract, edits }: CheckForbiddenTestEditInput): Result.Result<void, string> {
  const governedFiles = new Set(contract.governed);
  const forbidden = edits.find((edit) => !governedFiles.has(edit.path) && TEST_FILE_PATTERN.test(edit.path));

  if (forbidden === undefined) {
    return Result.void;
  }

  const file = JSON.stringify(forbidden.path);
  const contractName = JSON.stringify(contract.name);

  return Result.fail(
    `the patch edits test file ${file}, which is not governed by ${contractName}; fix production code only or submit no edits if the existing tests assert the reported behavior`,
  );
}

/**
 * Applies the patch on top of the kept fixes in memory, then asks for acceptance. A patch whose edits no longer apply
 * on top of the kept fixes is rejected with that reason, so the lead can write it again against the patched text.
 */
async function tryPatch({ context, fixedTargets, keptEdits, patch, target, unfixedTargets }: TryPatchInput): Promise<Result.Result<readonly string[], string>> {
  const edits = [...keptEdits, ...patch.edits];
  const applied = await applyPatchEdits({ edits, root: context.root });

  if (Result.isFailure(applied)) {
    return Result.fail(`the patch does not apply on top of the fixes kept so far: ${applied.failure}`);
  }

  const diff = buildUnifiedDiff({ files: applied.success });
  const paths = patch.edits.map((edit) => edit.path);
  const touched = [...new Set(paths)];

  return await acceptPatch({ context, diff, edits, fixedTargets, summary: patch.summary, target, touched, unfixedTargets });
}

type EvaluatePatchInput = Readonly<{
  context: FixContext;
  costUsd: number;
  fixedTargets: ReadonlySet<string>;
  kept: readonly KeptFix[];
  patch: Patch;
  target: FixTarget;
  unfixedTargets: ReadonlySet<string>;
}>;

async function evaluatePatch({ context, costUsd, fixedTargets, kept, patch, target, unfixedTargets }: EvaluatePatchInput): Promise<Attempt> {
  const testCheck = checkForbiddenTestEdit({ contract: target.contract, edits: patch.edits });

  if (Result.isFailure(testCheck)) {
    return { costUsd, outcome: Result.fail(testCheck.failure) };
  }

  const keptEdits = kept.flatMap((fix) => fix.edits);
  const accepted = await tryPatch({ context, fixedTargets, keptEdits, patch, target, unfixedTargets });

  return { costUsd, outcome: Result.map(accepted, (acceptedBy) => ({ costUsd, fix: { ...patch, acceptedBy, covered: [], target }, kind: 'kept' })) };
}

/** One attempt: write a patch, then try it. A finished outcome is a success, and a rejection's reason is a failure to retry on. */
async function runAttempt({ context, feedback, fixedTargets = new Set<string>(), kept, keptDiff, target, unfixedTargets = new Set<string>() }: RunAttemptInput): Promise<Attempt> {
  const written = await writePatch({ context, feedback, kept: keptDiff, target });
  const { costUsd } = written;

  if (Result.isFailure(written.patch)) {
    return { costUsd, outcome: Result.succeed({ costUsd, kind: 'dropped', reason: `the patch job failed: ${written.patch.failure}` }) };
  }

  const patch = written.patch.success;

  if (patch.edits.length === 0) {
    return { costUsd, outcome: Result.succeed({ costUsd, kind: 'dropped', reason: `no fix: ${patch.summary}` }) };
  }

  return await evaluatePatch({ context, costUsd, fixedTargets, kept, patch, target, unfixedTargets });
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
