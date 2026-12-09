/** Verifying one affected contract's selected clauses deterministically via `runChecks` or via `keeper.check`. */

import { Result } from 'effect';
import type { Case, CheckRun, Contract, Decision, Edit } from '../../protocol/index.mts';
import { FIXED_SURFACE_NAME } from '../draft/index.mts';
import { trimOutput } from '../find/index.mts';
import type { FixContext } from './types.mts';

type FilterScopedEditsInput = { readonly contract: Contract; readonly edits: readonly Edit[] };
type ReadHoldingInput = { readonly clauses: readonly string[]; readonly contract: Contract; readonly decisions: readonly Decision[] };
type ReadScriptHoldingInput = { readonly clauses: readonly string[]; readonly contract: Contract; readonly runs: readonly CheckRun[] };
type ListScriptClausesInput = { readonly clauses: readonly string[]; readonly context: FixContext; readonly contract: Contract };

/** Input of `verifyContractClauses`. */
type VerifyContractClausesInput = {
  readonly clauses: readonly string[];
  readonly context: FixContext;
  readonly contract: Contract;
  readonly diff: string;
  readonly edits: readonly Edit[];
  readonly summary: string;
};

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

/** Every checked reading clause must hold. The first one that does not, or that has no decision, gives the reason. */
function readHolding({ clauses, contract, decisions }: ReadHoldingInput): Result.Result<void, string> {
  for (const id of clauses) {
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

/** Every checked script clause must pass every listed check on the patched view. */
function readScriptHolding({ clauses, contract, runs }: ReadScriptHoldingInput): Result.Result<void, string> {
  for (const id of clauses) {
    const own = runs.filter((run) => run.clause === id);

    if (own.length === 0) {
      return Result.fail(`no check ran for ${id} of ${contract.name}`);
    }

    const failed = own.find((run) => run.result !== 'holds');

    if (failed !== undefined) {
      const tail = trimOutput({ text: failed.output });

      return Result.fail(`the check of ${contract.name} finds ${id} ${failed.result}: ${tail}`);
    }
  }

  return Result.void;
}

function listScriptClauses({ clauses, context, contract }: ListScriptClausesInput): readonly string[] {
  if (context.runChecks === undefined) {
    return [];
  }

  const receiptClauses = contract.receipt?.clauses;

  return clauses.filter((id) => {
    const entry = receiptClauses?.[id];

    return entry?.settled_by === 'script' && entry.checks.length > 0;
  });
}

type RunScriptPhaseInput = {
  readonly context: FixContext;
  readonly contract: Contract;
  readonly patchCase: Case;
  readonly scriptClauses: readonly string[];
};

type RunReadingPhaseInput = {
  readonly context: FixContext;
  readonly contract: Contract;
  readonly diff: string;
  readonly patchCase: Case;
  readonly readingClauses: readonly string[];
};

type VerifyFixedSurfaceInput = RunScriptPhaseInput & {
  readonly clauses: readonly string[];
};

type RunVerifiedPhasesInput = RunScriptPhaseInput & {
  readonly clauses: readonly string[];
  readonly diff: string;
};

async function runScriptPhase({ context, contract, patchCase, scriptClauses }: RunScriptPhaseInput): Promise<Result.Result<void, string>> {
  if (scriptClauses.length === 0 || context.runChecks === undefined) {
    return Result.void;
  }

  const runs = await context.runChecks({ clauses: scriptClauses, contract, tree: { case: patchCase, root: context.root } });

  return readScriptHolding({ clauses: scriptClauses, contract, runs });
}

async function verifyFixedSurface({ clauses, context, contract, patchCase, scriptClauses }: VerifyFixedSurfaceInput): Promise<Result.Result<void, string>> {
  if (context.runChecks === undefined) {
    return Result.fail(`cannot verify ${FIXED_SURFACE_NAME} without a check runner`);
  }

  const runnableIds = new Set(scriptClauses);
  const missing = clauses.filter((id) => !runnableIds.has(id));

  if (missing.length > 0) {
    const missingList = missing.join(', ');

    return Result.fail(`${FIXED_SURFACE_NAME} has no runnable script check for ${missingList}`);
  }

  return await runScriptPhase({ context, contract, patchCase, scriptClauses });
}

async function runReadingPhase({ context, contract, diff, patchCase, readingClauses }: RunReadingPhaseInput): Promise<Result.Result<void, string>> {
  if (readingClauses.length === 0) {
    return Result.void;
  }

  const keeper = context.readKeeper({ contract: contract.name });
  const decisions = await keeper.check({ clauses: readingClauses, diff, failures: [], tree: { case: patchCase, root: context.root } });

  return readHolding({ clauses: readingClauses, contract, decisions });
}

async function runVerifiedPhases({ clauses, context, contract, diff, patchCase, scriptClauses }: RunVerifiedPhasesInput): Promise<Result.Result<void, string>> {
  const scriptResult = await runScriptPhase({ context, contract, patchCase, scriptClauses });

  if (Result.isFailure(scriptResult)) {
    return scriptResult;
  }

  const scriptClauseIds = new Set(scriptClauses);
  const readingClauses = clauses.filter((id) => !scriptClauseIds.has(id));

  return await runReadingPhase({ context, contract, diff, patchCase, readingClauses });
}

/**
 * Verifies the selected clauses of one contract on the patched view:
 * - Clauses settled by script run deterministically via `runChecks` without waking any LLM keeper.
 * - `fixed-surface` fails closed without runnable script checks and never wakes an LLM keeper.
 * - Only remaining reading-settled (or unreceipted) clauses call `keeper.check`.
 */
export async function verifyContractClauses({ clauses, context, contract, diff, edits, summary }: VerifyContractClausesInput): Promise<Result.Result<void, string>> {
  if (clauses.length === 0) {
    return Result.void;
  }

  const patchCase: Case = { edits: filterScopedEdits({ contract, edits }), expected: 'holds', kind: 'fix', name: 'patch', why: summary };
  const scriptClauses = listScriptClauses({ clauses, context, contract });

  if (contract.name === FIXED_SURFACE_NAME) {
    return await verifyFixedSurface({ clauses, context, contract, patchCase, scriptClauses });
  }

  return await runVerifiedPhases({ clauses, context, contract, diff, patchCase, scriptClauses });
}
