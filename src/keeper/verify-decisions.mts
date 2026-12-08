/**
 * Checks a keeper's decisions: a span must lie in a governed file, and a fix must add no file that the contract does not
 * govern and must make the failing check pass.
 */
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Option } from 'effect';
import { findUngovernedAdd, listGovernedFiles, readContractPath, readViewContractPath } from '../cases/index.mts';
import type { CheckRun, Contract, Decision, Edit, Finding, Fix, RunIsolated, Tree } from '../protocol/index.mts';

/** Input of `verifyDecisions`. */
type VerifyDecisionsInput = {
  readonly contract: Contract;
  readonly decisions: readonly Decision[];
  /** The checks that failed on this tree, from the `check` job's input. */
  readonly failures: readonly CheckRun[];
  readonly runIsolated: RunIsolated;
  readonly tree: Tree;
};

type FixInput = Omit<VerifyDecisionsInput, 'decisions'> & { readonly failure: CheckRun; readonly fix: Fix };

type ReadViewInput = { readonly contract: Contract; readonly fix: Fix; readonly tree: Tree };

/**
 * How the sandbox sees the tree: its case's edits and folder, and the fix's edits on top. `files` are the governed files
 * the check is told, as on every other run of a check.
 */
type FixView = { readonly edits: readonly Edit[]; readonly files?: readonly string[]; readonly tree?: string };

/**
 * The view of the tree with its case applied, and the fix's edits on top. On the project the check is told the governed
 * files and the files the case and the fix add; on a tree case it walks the tree, as the runner runs it.
 */
function readView({ contract, fix, tree }: ReadViewInput): FixView {
  const caseEdits = tree.case?.edits ?? [];
  const edits = [...caseEdits, ...fix.edits];
  const folder = tree.case?.tree;

  if (folder === undefined) {
    const files = listGovernedFiles({ contract, edits });

    return { edits, files };
  }

  return { edits, tree: readContractPath({ contract, path: `assets/${folder}`, root: tree.root }) };
}

/** Whether the failing check passes on the tree with the fix applied. */
async function isFixed(input: FixInput): Promise<boolean> {
  const { contract, failure, runIsolated, tree } = input;
  const root = await realpath(tree.root);
  const assets = readViewContractPath({ contract, path: 'assets', root });
  const scope = join(root, contract.scope);
  const argv = failure.run.map((value) => value.replaceAll('{assets}', assets).replaceAll('{scope}', scope));
  const view = readView(input);
  const isolated = await runIsolated({ ...view, argv, cwd: contract.scope, root, scope: contract.scope });

  return isolated.ended === 'exit' && isolated.exit === 0;
}

type FindingInput = Omit<VerifyDecisionsInput, 'decisions'> & { readonly finding: Finding };

type EveryFixedInput = Omit<VerifyDecisionsInput, 'decisions'> & { readonly fix: Fix };

/** Whether every failing check of the clause passes with the fix. */
async function isEveryCheckFixed(input: EveryFixedInput): Promise<boolean> {
  for (const failure of input.failures) {
    // oxlint-disable-next-line no-await-in-loop -- Each failing check runs alone in the sandbox, and the first that still fails drops the fix.
    const fixed = await isFixed({ ...input, failure });

    if (!fixed) {
      return false;
    }
  }

  return true;
}

/** Keeps the fix only when it adds no ungoverned file and every failing check of the clause passes with it. */
async function verifyFix(input: FindingInput): Promise<Finding> {
  const { contract, finding, failures } = input;
  const { fix, ...rest } = finding;

  if (fix === undefined || failures.length === 0) {
    return rest;
  }

  const ungoverned = findUngovernedAdd({ edits: fix.edits, governs: contract.governs });
  const isKept = Option.isNone(ungoverned) && (await isEveryCheckFixed({ ...input, fix }));

  if (isKept) {
    return finding;
  }

  return rest;
}

type DecisionInput = Omit<VerifyDecisionsInput, 'decisions'> & { readonly decision: Decision };

async function verifyDecision(input: DecisionInput): Promise<Decision> {
  const { contract, decision } = input;
  const governedFiles = new Set(contract.governed);
  const failures = input.failures.filter((run) => run.clause === decision.clause && run.result !== 'holds');
  const spans = decision.findings.filter((finding) => governedFiles.has(finding.path));
  const findings: Finding[] = [];

  for (const finding of spans) {
    // oxlint-disable-next-line no-await-in-loop -- Fixes are verified one at a time, because one contract's checks run one after another in the sandbox.
    const verified = await verifyFix({ ...input, failures, finding });

    findings.push(verified);
  }

  return { ...decision, findings };
}

/**
 * Drops findings whose span is not in a governed file, fixes that add a file the contract does not govern, and fixes that
 * do not make the clause's failing checks pass.
 */
export async function verifyDecisions(input: VerifyDecisionsInput): Promise<readonly Decision[]> {
  const verified: Decision[] = [];

  for (const decision of input.decisions) {
    // oxlint-disable-next-line no-await-in-loop -- Decisions are verified in order, one sandbox at a time.
    const kept = await verifyDecision({ ...input, decision });

    verified.push(kept);
  }

  return verified;
}
