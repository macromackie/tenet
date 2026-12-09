/** Tests of the fixed contracts: their stated clauses, their checks, and that nothing emits or writes them. */

import { strict as assert } from 'node:assert';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { buildFixedContracts, type FixedContracts } from 'tenet/lead';
import type { Contract, Isolated } from 'tenet/protocol';
import { buildFilePiece, readTree, runCompose } from '../draft/index.mts';
import { buildDraftSubmit, buildSurveySubmit, planSteps, runSort, writeProject } from '../survey/index.mts';
import { buildSettings, runChecks } from './index.mts';

type BuildFixedInput = { readonly root: string };

const FILES = [
  ['src/money.ts', 'export function roundMoney(cents) { return cents; }\n'],
  ['src/refund.ts', "import { roundMoney } from './money';\nexport const refundCap = roundMoney(100);\n"],
  ['README.md', 'docs'],
] as const;

const PROJECT_FILES = FILES.map(([path]) => path);
const SORTED_FILES = [FILES[2], FILES[0], FILES[1]];
const FIXED = { suite: 'exit 0', surface: ['src/**'] };

async function buildFixed({ root }: BuildFixedInput): Promise<FixedContracts> {
  const settings = buildSettings({ fixed: FIXED });

  return await buildFixedContracts({ files: PROJECT_FILES, home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` }, settings });
}

/** Clause: lead/everything-under-fixed-is-a-stated-contract-with-its-own-keeper. */
async function checkStatedContracts(): Promise<void> {
  const root = await writeProject({ files: FILES });
  const { contracts, surface } = await buildFixed({ root });
  const summary = contracts.map((contract) => [contract.name, contract.clauses.map((clause) => [clause.sentence, clause.source])]);
  const suiteEntries = contracts.at(0)?.receipt?.clauses ?? {};
  const suiteChecks = Object.values(suiteEntries).flatMap((entry) => entry.checks);
  const report = Option.getOrThrow(surface);

  assert.deepEqual(summary, [
    ['fixed-suite', [['The fixed suite passes.', { type: 'stated' }]]],
    ['fixed-surface', [['No existing name or path in the fixed surface changes.', { type: 'stated' }]]],
  ]);
  assert.deepEqual(suiteChecks, [{ files: {}, run: ['sh', '-c', 'exit 0'] }]);
  assert.deepEqual(report, { checks: 2, names: 1, pairs: 1, paths: 2 });
}

type RunMovedInput = { readonly contract: Contract; readonly root: string };

/** Input of `buildSurfaceContract`: the project root, as for `buildFixed`. */
type BuildSurfaceContractInput = BuildFixedInput;

async function buildSurfaceContract({ root }: BuildSurfaceContractInput): Promise<Contract> {
  const { contracts } = await buildFixed({ root });
  const surface = contracts.at(1);

  assert.ok(surface !== undefined);

  return surface;
}

/** Runs the checks with refund.ts renamed, then puts it back. */
async function runMoved({ contract, root }: RunMovedInput): Promise<readonly Isolated[]> {
  const from = join(root, 'src/refund.ts');
  const to = join(root, 'src/refunds.ts');

  await rename(from, to);

  const runs = await runChecks({ contract, root });

  await rename(to, from);

  return runs;
}

/** Clause: lead/everything-under-fixed-is-a-stated-contract-with-its-own-keeper (the surface checks catch a rename, run in the sandbox). */
async function checkSurfaceCatchesRenames(): Promise<void> {
  const root = await writeProject({ files: FILES });
  const surface = await buildSurfaceContract({ root });
  const before = await runChecks({ contract: surface, root });
  const [movedPaths] = await runMoved({ contract: surface, root });

  await writeFile(`${root}/src/money.ts`, 'export function round(cents) { return cents; }\n');

  const [, renamedNames] = await runChecks({ contract: surface, root });
  const codes = before.map((run) => run.exit);

  assert.deepEqual(codes, [0, 0]);
  assert.match(movedPaths?.output ?? '', /missing path: src\/refund\.ts/v);
  assert.match(renamedNames?.output ?? '', /missing name: roundMoney in src\/money\.ts/v);
}

/** Clause: lead/everything-under-fixed-is-a-stated-contract-with-its-own-keeper (held in memory, never emitted). */
async function checkNeverEmitted(): Promise<void> {
  const survey = buildSurveySubmit({ notCode: ['README.md'], pieces: [['src/money.ts', 'function', []], ['src/refund.ts', 'function', ['src/money.ts']]] });
  const plan = planSteps({ steps: [survey] });
  const { record, root } = await runSort({ files: FILES, plan });
  const { contracts } = await buildFixed({ root });
  const tree = await readTree({ root });
  const emitted = JSON.stringify(record.events);

  assert.equal(contracts.length, 2);
  assert.doesNotMatch(emitted, /fixed-/v);
  assert.deepEqual(tree, SORTED_FILES);
}

/** Clause: lead/everything-under-fixed-is-a-stated-contract-with-its-own-keeper (a draft may not take a fixed name). */
async function checkReservedNames(): Promise<void> {
  const piece = buildFilePiece({ kind: 'function', path: 'src/money.ts' });
  const taken = buildDraftSubmit({ clauses: [['roundMoney() keeps whole cents.', 'observed', '']], governs: ['src/money.ts'], kind: 'function', name: 'fixed-suite' });
  const plan = planSteps({ steps: [taken] });
  const { all, model } = await runCompose({ files: FILES, order: [piece], plan });
  const errors = model.jobs.flatMap((job) => job.errors).join('\n');

  assert.match(errors, /fixed-suite/v);
  assert.equal(all.composed.length, 0);
}

/** Clause: lead/everything-under-fixed-is-a-stated-contract-with-its-own-keeper (no table, no contracts). */
async function checkNoFixed(): Promise<void> {
  const root = await writeProject({ files: FILES });
  const settings = buildSettings({});
  const fixed = await buildFixedContracts({ files: PROJECT_FILES, home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` }, settings });

  assert.deepEqual(fixed.contracts, []);
  assert.equal(fixed.surface._tag, 'None');
}

const NOISY_PYTHON_FILES = [
  ['src/a.py', '# shared comment note\ndef compute_total(val):\n    ret = val\n    err = None\n    return ret\n'],
  ['src/b.py', '# shared comment note\ndef run_caller(val):\n    ret = compute_total(val)\n    err = None\n    return ret\n'],
] as const;

const REFACTORED_A_PY = 'def compute_total(amount):\n    out = amount\n    return out\n';

async function buildNoisySurface(): Promise<Readonly<{ fixed: Awaited<ReturnType<typeof buildFixedContracts>>; root: string }>> {
  const root = await writeProject({ files: NOISY_PYTHON_FILES });
  const settings = buildSettings({ fixed: { surface: ['src/**'] } });

  const fixed = await buildFixedContracts({
    files: ['src/a.py', 'src/b.py'],
    home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` },
    settings,
  });

  return { fixed, root };
}

/** Internal locals, comments, and keywords shared across files are not frozen as surface names. */
async function checkSurfaceIgnoresCommentsAndLocals(): Promise<void> {
  const { fixed, root } = await buildNoisySurface();
  const contract = fixed.contracts.at(0);
  const surfaceReport = Option.getOrThrow(fixed.surface);

  assert.ok(contract !== undefined);
  assert.deepEqual(surfaceReport, { checks: 2, names: 1, pairs: 1, paths: 2 });

  // Refactoring internal local names (`ret`/`err`/`val`) and comments in `src/a.py` still passes fixed-surface.
  await writeFile(`${root}/src/a.py`, REFACTORED_A_PY);

  const afterRefactor = await runChecks({ contract, root });
  const codes = afterRefactor.map((run) => run.exit);

  assert.deepEqual(codes, [0, 0]);
}

void describe('fixed', () => {
  void it('turns suite and surface into stated contracts with their checks', async () => await checkStatedContracts());
  void it('fails the surface checks when a path or a shared name changes', async () => await checkSurfaceCatchesRenames());
  void it('ignores shared comments, keywords, and local variables so internal refactors pass', async () => await checkSurfaceIgnoresCommentsAndLocals());
  void it('never emits or writes the fixed contracts', async () => await checkNeverEmitted());
  void it('rejects a drafted contract that takes a fixed name', async () => await checkReservedNames());
  void it('holds no fixed contract when the settings fix nothing', async () => await checkNoFixed());
});
