/** Tests of the survey: kinds, order, governed code and exemptions. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { Piece } from '../../../lead/index.mts';
import { buildContract, buildSurveySubmit, planSteps, runSort } from './index.mts';

type ReadPathsInput = { readonly pieces: readonly Piece[] };

type ReadErrorsInput = { readonly at: number; readonly jobs: readonly { readonly errors: readonly string[] }[] };

function readPaths({ pieces }: ReadPathsInput): readonly string[] {
  return pieces.map((piece) => piece.path);
}

/** Every tool error of one job, one per line. */
function readErrors({ at, jobs }: ReadErrorsInput): string {
  const job = jobs.at(at);

  if (job === undefined) {
    return '';
  }

  return job.errors.join('\n');
}

/** Clause: lead/the-lead-visits-pieces-from-the-leaves-of-the-import-graph. */
async function checkLeavesFirst(): Promise<void> {
  const files = [['a.txt', 'uses b'], ['b.txt', 'uses c'], ['c.txt', 'leaf'], ['README.md', 'docs']] as const;

  const step = buildSurveySubmit({
    notCode: ['README.md'],
    pieces: [['a.txt', 'function', ['b.txt']], ['b.txt', 'function', ['./c']], ['c.txt', 'function', []]],
  });

  const plan = planSteps({ steps: [step] });
  const { record, sorted } = await runSort({ files, plan });
  const events = record.events.filter((event) => event.event === 'piece');
  const order = readPaths({ pieces: sorted.order });
  const middle = sorted.pieces.find((piece) => piece.path === 'b.txt');

  assert.deepEqual(order, ['c.txt', 'b.txt', 'a.txt']);
  assert.equal(events.length, 3);
  assert.deepEqual(middle?.imports, [{ piece: 'c.txt' }]);
}

/** Clause: lead/the-lead-visits-pieces-from-the-leaves-of-the-import-graph (a cycle is broken by path order). */
async function checkCycleBroken(): Promise<void> {
  const files = [['x.txt', 'x'], ['y.txt', 'y'], ['z.txt', 'z']] as const;
  const pieces = [['z.txt', 'function', ['x.txt']], ['y.txt', 'function', ['x.txt']], ['x.txt', 'function', ['y.txt']]] as const;
  const step = buildSurveySubmit({ notCode: [], pieces });
  const plan = planSteps({ steps: [step] });
  const { sorted } = await runSort({ files, plan });
  const order = readPaths({ pieces: sorted.order });

  assert.deepEqual(order, ['x.txt', 'y.txt', 'z.txt']);
}

/** Clause: lead/tenet-scan-drafts-one-contract-for-each-piece-and-marks-every (governed code keeps its contract). */
async function checkGovernedNotSurveyed(): Promise<void> {
  const contract = buildContract({ clauses: [], governed: ['src/money.txt'], governs: ['src/money.txt'], name: 'money' });
  const step = buildSurveySubmit({ notCode: [], pieces: [['src/use.txt', 'function', ['src/money.txt']]] });
  const files = [['src/money.txt', 'MONEY-SOURCE'], ['src/use.txt', 'uses money']] as const;
  const plan = planSteps({ steps: [step] });
  const { model, sorted } = await runSort({ contracts: [contract], files, plan });
  const messages = model.jobs.map((job) => job.input.message).join('\n');
  const summary = sorted.pieces.map((piece) => ({ imports: piece.imports, path: piece.path }));

  assert.doesNotMatch(messages, /MONEY-SOURCE/v);
  assert.deepEqual(summary, [{ imports: [{ contract: 'money' }], path: 'src/use.txt' }]);
}

/** Clause: lead/every-piece-of-code-is-one-of-four-kinds-or-is-exempt-with-a. */
async function checkExemptWithReason(): Promise<void> {
  const files = [['legacy/old.txt', 'old'], ['legacy/older.txt', 'older'], ['main.txt', 'main']] as const;
  const exempt = [{ path: 'legacy/**', reason: 'Generated client.' }];
  const step = buildSurveySubmit({ notCode: [], pieces: [['main.txt', 'boundary', []]] });
  const plan = planSteps({ steps: [step] });
  const { model, record, sorted } = await runSort({ exempt, files, plan });
  const order = readPaths({ pieces: sorted.order });
  const first = record.events.at(0);

  assert.deepEqual(first, { event: 'piece', kind: 'exempt', path: 'legacy', reason: 'Generated client.' });
  assert.equal(model.jobs.length, 1);
  assert.deepEqual(order, ['main.txt']);
}

/** Clause: lead/every-piece-of-code-is-one-of-four-kinds-or-is-exempt-with-a (a mixed piece carries a split). */
async function checkMixedNeedsSplit(): Promise<void> {
  const bare = buildSurveySubmit({ notCode: [], pieces: [['report.txt', 'mixed', []]] });
  const split = [{ kind: 'function', path: 'report-format.txt' }, { kind: 'boundary', path: 'report-write.txt' }];
  const piece = { imports: [], kind: 'mixed', path: 'report.txt', reason: 'Formats and writes a file.', split };
  const plan = planSteps({ steps: [bare, { arguments: { not_code: [], pieces: [piece] }, tool: 'submit' }] });
  const { model, record, sorted } = await runSort({ files: [['report.txt', 'formats and writes']], plan });
  const errors = readErrors({ at: 0, jobs: model.jobs });
  const first = record.events.at(0);

  assert.match(errors, /report\.txt is mixed, so split it/v);
  assert.deepEqual(first, { event: 'piece', kind: 'mixed', path: 'report.txt', reason: 'Formats and writes a file.', split });
  assert.deepEqual(sorted.order, []);
}

/** Clause: lead/every-piece-of-code-is-one-of-four-kinds-or-is-exempt-with-a (only a folder is a package). */
async function checkPackageIsFolder(): Promise<void> {
  const files = [['lib/a.txt', 'a'], ['lib/b.txt', 'b']] as const;
  const asFile = buildSurveySubmit({ notCode: ['lib/b.txt'], pieces: [['lib/a.txt', 'package', []]] });
  const asFolder = buildSurveySubmit({ notCode: [], pieces: [['lib', 'package', []]] });
  const plan = planSteps({ steps: [asFile, asFolder] });
  const { model, sorted } = await runSort({ files, plan });
  const errors = readErrors({ at: 0, jobs: model.jobs });
  const covered = sorted.order.at(0)?.files;

  assert.match(errors, /lib\/a\.txt is a file, and only a folder can be a package/v);
  assert.deepEqual(covered, ['lib/a.txt', 'lib/b.txt']);
}

/** Clause: lead/every-piece-of-code-is-one-of-four-kinds-or-is-exempt-with-a (every file is sorted once). */
async function checkEveryFileOnce(): Promise<void> {
  const files = [['a.txt', 'a'], ['b.txt', 'b']] as const;
  const partial = buildSurveySubmit({ notCode: [], pieces: [['a.txt', 'function', ['nowhere.txt']]] });
  const whole = buildSurveySubmit({ notCode: ['b.txt'], pieces: [['a.txt', 'function', []]] });
  const plan = planSteps({ steps: [partial, whole] });
  const { model, sorted } = await runSort({ files, plan });
  const errors = readErrors({ at: 0, jobs: model.jobs });

  assert.match(errors, /b\.txt is missing/v);
  assert.match(errors, /imports nowhere\.txt, which is no file or folder of the project/v);
  assert.equal(sorted.order.length, 1);
}

void describe('survey', () => {
  void it('orders pieces from the leaves of the import graph upward', async () => await checkLeavesFirst());
  void it('breaks an import cycle by path order', async () => await checkCycleBroken());
  void it('does not survey code an existing contract governs', async () => await checkGovernedNotSurveyed());
  void it('reports exempt code as one piece with its reason', async () => await checkExemptWithReason());
  void it('requires a split for a mixed piece', async () => await checkMixedNeedsSplit());
  void it('accepts a package only as a folder', async () => await checkPackageIsFolder());
  void it('sorts every file of a job once and resolves every import', async () => await checkEveryFileOnce());
});
