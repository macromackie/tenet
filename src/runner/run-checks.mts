import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { findUngovernedAdd, listGovernedFiles, readContractPath, readViewContractPath } from '../cases/index.mts';
import type { BlindCase, CheckEntry, CheckRun, Contract, Edit, IsolatedInput, RunChecks, RunIsolated } from '../protocol/index.mts';
import { classifyCheck } from './classify-check.mts';
import { expandCheckArgv } from './expand-check-argv.mts';
import { parseFindings } from './parse-findings.mts';
import { resolveCaseTree } from './resolve-case-tree.mts';

/** How many contracts run at once by default. */
export const DEFAULT_CONTRACT_CONCURRENCY = 4;

type RunOneCheckInput = Readonly<{
  check: CheckEntry;
  clause: string;
  contract: Contract;
  root: string;
  runIsolated: RunIsolated;
  testCase: Option.Option<BlindCase>;
}>;

type RunClauseInput = Readonly<{ clause: string; contract: Contract; root: string; runIsolated: RunIsolated; testCase: Option.Option<BlindCase> }>;
type ReadCaseFieldsInput = Readonly<{ contract: Contract; root: string; testCase: Option.Option<BlindCase> }>;
type CaseFields = Pick<IsolatedInput, 'edits' | 'files' | 'tree'>;
type ReadEditFieldsInput = Readonly<{ contract: Contract; edits: readonly Edit[] }>;

/** An edit case is told the governed files and the files it adds, and is refused when it adds an ungoverned file. */
function readEditFields({ contract, edits }: ReadEditFieldsInput): Result.Result<CaseFields, string> {
  const ungoverned = findUngovernedAdd({ edits, governs: contract.governs });

  if (Option.isSome(ungoverned)) {
    return Result.fail(ungoverned.value.message);
  }

  const files = listGovernedFiles({ contract, edits });

  return Result.succeed({ edits, files });
}

/**
 * A tree case names a folder under `assets/cases/`, or is refused, and it is the whole scope. A run on the project,
 * with or without an edit case, is told the contract's governed files and the files the case's edits add. An edit case
 * that adds a file no `governs` glob matches is refused.
 */
async function readCaseFields({ contract, root, testCase }: ReadCaseFieldsInput): Promise<Result.Result<CaseFields, string>> {
  if (Option.isNone(testCase)) {
    const governed = listGovernedFiles({ contract, edits: [] });

    return Result.succeed({ files: governed });
  }

  const { edits = [], tree } = testCase.value;

  if (tree !== undefined) {
    const assets = readContractPath({ contract, path: 'assets', root });
    const found = await resolveCaseTree({ assets, tree });

    return Result.map(found, (folder) => ({ tree: folder }));
  }

  return readEditFields({ contract, edits });
}

async function runOneCheck({ check, clause, contract, root, runIsolated, testCase }: RunOneCheckInput): Promise<CheckRun> {
  const assets = readViewContractPath({ contract, path: 'assets', root });
  const scope = join(root, contract.scope);
  const argv = expandCheckArgv({ argv: check.run, assets, scope });
  const caseFields = await readCaseFields({ contract, root, testCase });

  if (Result.isFailure(caseFields)) {
    return { clause, exit: null, findings: [], ms: 0, output: caseFields.failure, result: 'error', run: check.run };
  }

  const isolated = await runIsolated({ argv, cwd: contract.scope, root, scope: contract.scope, ...caseFields.success });
  const findings = parseFindings({ output: isolated.output, root });
  const result = classifyCheck({ isolated });

  return { clause, exit: isolated.exit, findings, ms: isolated.ms, output: isolated.output, result, run: check.run };
}

async function runClause({ clause, contract, root, runIsolated, testCase }: RunClauseInput): Promise<readonly CheckRun[]> {
  const checks = contract.receipt?.clauses[clause]?.checks ?? [];
  const runs: CheckRun[] = [];

  for (const check of checks) {
    // oxlint-disable-next-line no-await-in-loop -- Checks of one clause run one after another, and the first that does not hold ends the clause.
    const run = await runOneCheck({ check, clause, contract, root, runIsolated, testCase });

    runs.push(run);

    if (run.result !== 'holds') {
      break;
    }
  }

  return runs;
}

/** Input of `createRunChecks`. `runIsolated` is the run's sandbox. */
type CreateRunChecksInput = Readonly<{ runIsolated: RunIsolated }>;

/**
 * Runs the listed checks of some clauses on one tree, one after another, each in a fresh sandboxed view with the
 * tree's case applied. `{assets}` and `{scope}` expand to paths inside the view, and the scope is the working folder.
 */
export function createRunChecks({ runIsolated }: CreateRunChecksInput): RunChecks {
  return async function runChecks({ clauses, contract, tree }) {
    const root = await realpath(tree.root);
    const testCase = Option.fromUndefinedOr(tree.case);
    const runs: CheckRun[] = [];

    for (const clause of clauses) {
      // oxlint-disable-next-line no-await-in-loop -- Clauses of one contract run one after another, so one contract never holds more than one sandbox at a time.
      const clauseRuns = await runClause({ clause, contract, root, runIsolated, testCase });

      runs.push(...clauseRuns);
    }

    return runs;
  };
}
