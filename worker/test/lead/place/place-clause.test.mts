/** Tests of `tenet require`: where a required sentence goes, and that it is kept byte for byte. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { hashBytes } from '../../../cases/index.mts';
import { type Clause, type Contract, deriveClauseId, type Source } from '../../../protocol/index.mts';
import { planByJob } from '../draft/index.mts';
import { buildContract, buildDraftSubmit, planSteps, type PlayedJob, type ScriptStep } from '../survey/index.mts';
import { buildPlaceSubmit, runPlace } from './index.mts';

type BuildClauseInput = { readonly line: number; readonly sentence: string; readonly source: Source };

type ReadErrorsInput = { readonly jobs: readonly PlayedJob[] };

type BuildWithNotesInput = { readonly notes: string };

const STATED = 'Money is never negative.';
const DERIVED = 'Money rounds half up.';
const OBSERVED = 'Money prints two decimals.';
const FILES = [['src/money.txt', 'money'], ['src/refund.txt', 'refund']] as const;
const ENCODER = new TextEncoder();

function buildClause({ line, sentence, source }: BuildClauseInput): Clause {
  const id = deriveClauseId({ sentence });

  return { id, line, prose: '', sentence, source };
}

const CLAUSES = [
  buildClause({ line: 7, sentence: STATED, source: { by: '@macromackie', on: '2026-11-01', type: 'stated' } }),
  buildClause({ line: 11, sentence: DERIVED, source: { from: 'the doc comment on round()', type: 'derived' } }),
  buildClause({ line: 15, sentence: OBSERVED, source: { type: 'observed' } }),
];

const STATED_ID = deriveClauseId({ sentence: STATED });
const OBSERVED_ID = deriveClauseId({ sentence: OBSERVED });
const DERIVED_ID = deriveClauseId({ sentence: DERIVED });
const AGAINST = 'Money may be negative for a refund.';
const REFUND = 'A refund never exceeds its charge.';
const ADA = { by: 'ada', on: '2026-11-30', type: 'stated' } as const;
const HASH_PREFIX = 'blake3:';

const MONEY = buildContract({ clauses: CLAUSES, governed: ['src/money.txt'], governs: ['src/money.txt'], name: 'money' });

function readErrors({ jobs }: ReadErrorsInput): string {
  return jobs.flatMap((job) => job.errors).join('\n');
}

type ReadQuestionIdInput = { readonly text: string };

/** The question id as the contract format defines it, for a disagreement with the stated clause. */
function readQuestionId({ text }: ReadQuestionIdInput): string {
  const bytes = ENCODER.encode(`disagreement\0${STATED_ID}\0${text}`);
  const hash = hashBytes({ bytes });

  return `q-${hash.slice(HASH_PREFIX.length, HASH_PREFIX.length + 8)}`;
}

function buildWithNotes({ notes }: BuildWithNotesInput): Contract {
  return { ...MONEY, notes };
}

/** Clause: lead/tenet-require-adds-a-stated-clause-to-the-contract-that-governs (the sentence is kept byte for byte). */
async function checkByteForByte(): Promise<void> {
  const sentence = 'refund()  caps at the charge, “always”, even for 0.10.';
  const step = buildPlaceSubmit({ action: 'add', contract: 'money' });
  const plan = planSteps({ steps: [step] });
  const { placed, record } = await runPlace({ contracts: [MONEY], files: FILES, path: 'src/money.txt', plan, sentence });
  const added = { add_clause: { sentence, source: ADA } };

  assert.equal(placed.placed, 'added');
  assert.deepEqual(record.events, [{ change: added, event: 'contract', name: 'money' }]);
}

/**
 * Clause: lead/tenet-require-adds-a-stated-clause-to-the-contract-that-governs (a contradicted derived clause is kept,
 * and a person is asked whether to drop it).
 */
async function checkContradictedDerived(): Promise<void> {
  const sentence = 'Money rounds half to even.';
  const step = buildPlaceSubmit({ action: 'add', contract: 'money', contradicts: [DERIVED_ID] });
  const plan = planSteps({ steps: [step] });
  const { record } = await runPlace({ contracts: [MONEY], files: FILES, plan, sentence });
  const changes = record.events.map((event) => JSON.stringify(event));
  const [added = '', asked = ''] = changes;

  assert.equal(changes.length, 2);
  assert.doesNotMatch(added, /drop_clause|replace_clause/v);
  assert.match(added, /"add_clause"/v);
  assert.match(asked, /"event":"question".*"clause":"money-rounds-half-up".*"do":"drop"/v);
}

/** Clause: lead/the-lead-never-changes-a-stated-clause-or-a-pack-clause-and (contradicts and conflict keep to it). */
async function checkStatedKept(): Promise<void> {
  const dropStated = buildPlaceSubmit({ action: 'add', contract: 'money', contradicts: [STATED_ID] });
  const conflictObserved = buildPlaceSubmit({ action: 'conflict', clause: OBSERVED_ID, contract: 'money' });
  const plan = planSteps({ steps: [dropStated, conflictObserved] });
  const { model, placed, record } = await runPlace({ contracts: [MONEY], files: FILES, plan, sentence: AGAINST });
  const errors = readErrors({ jobs: model.jobs });

  assert.match(errors, /a stated clause: choose conflict/v);
  assert.match(errors, /is observed, so it is no conflict: choose add and list it in contradicts/v);
  assert.equal(placed.placed, 'failed');
  assert.deepEqual(record.events, []);
}

const CONFLICT_STEP = buildPlaceSubmit({ action: 'conflict', clause: STATED_ID, contract: 'money' });
const CONFLICT_PLAN = planSteps({ steps: [CONFLICT_STEP] });

/** Clause: lead/the-lead-never-changes-a-stated-clause-or-a-pack-clause-and (a contradiction becomes a question). */
async function checkContradictionAsks(): Promise<void> {
  const { placed, record } = await runPlace({ contracts: [MONEY], files: FILES, path: 'src/money.txt', plan: CONFLICT_PLAN, sentence: AGAINST });
  const text = `The required sentence "${AGAINST}" contradicts the stated clause "${STATED}".`;
  const id = readQuestionId({ text });

  assert.ok(placed.placed === 'asked');

  const { question } = placed;
  const effects = question.options.map((option) => [option.key, option.effect]);

  assert.deepEqual([question.kind, question.asked_by, question.clause, question.text, question.id], ['disagreement', 'lead', STATED_ID, text, id]);
  assert.deepEqual(effects, [['y', { do: 'state', sentence: AGAINST }], ['n', { do: 'note', text: AGAINST }]]);
  assert.deepEqual(record.events, [{ contract: 'money', event: 'question', question }]);
}

/** Clause: lead/tenet-require-adds-a-stated-clause-to-the-contract-that-governs (an exception goes to notes). */
async function checkExceptionToNotes(): Promise<void> {
  const sentence = 'src/legacy is exempt from the rounding rule until the importer is split.';
  const notes = '# Notes\n\n## Scope\n\n- Only money in euros.\n\n## Answers\n\n- Yes, round half up.\n';
  const step = buildPlaceSubmit({ action: 'scope', contract: 'money' });
  const plan = planSteps({ steps: [step] });
  const contracts = [buildWithNotes({ notes })];
  const { placed, record } = await runPlace({ contracts, files: FILES, plan, sentence });
  const expected = `# Notes\n\n## Scope\n\n- Only money in euros.\n- ${sentence}\n\n## Answers\n\n- Yes, round half up.\n`;

  assert.ok(placed.placed === 'scoped');
  assert.deepEqual(placed.note, { contract: 'money', notes: expected, path: '.contracts/money/assets/notes.md' });
  assert.deepEqual(record.events, []);
}

const DECIDE_NEW = buildPlaceSubmit({ action: 'new' });
const DRAFT_REFUND = buildDraftSubmit({ clauses: [['refund() of 0 returns 0.', 'observed', '']], governs: ['src/refund.txt'], kind: 'function', name: 'refund' });

const NEW_STEPS: ReadonlyMap<string, readonly ScriptStep[]> = new Map([
  ['place-a-refund-never-exceeds-its-charge', [DECIDE_NEW]],
  ['draft-src/refund.txt', [DRAFT_REFUND]],
]);

const NEW_PLAN = planByJob({ steps: NEW_STEPS });

/** Clause: lead/tenet-require-adds-a-stated-clause-to-the-contract-that-governs (a new contract starts with it). */
async function checkNewContract(): Promise<void> {
  const { model, placed, record } = await runPlace({ contracts: [MONEY], files: FILES, path: 'src/refund.txt', plan: NEW_PLAN, sentence: REFUND });
  const draftMessage = model.jobs.at(1)?.input.message ?? '';
  const hasSentence = draftMessage.includes(REFUND);

  assert.ok(placed.placed === 'created');

  const first = placed.composed.contract.clauses.at(0);

  assert.deepEqual([first?.sentence, first?.source], [REFUND, ADA]);
  assert.ok(hasSentence);
  assert.equal(record.events.length, 1);
}

/** Clause: lead/tenet-require-adds-a-stated-clause-to-the-contract-that-governs (no new contract without a path). */
async function checkNewNeedsPath(): Promise<void> {
  const step = buildPlaceSubmit({ action: 'new' });
  const plan = planSteps({ steps: [step] });
  const { model, placed } = await runPlace({ contracts: [MONEY], files: FILES, plan, sentence: REFUND });
  const errors = readErrors({ jobs: model.jobs });

  assert.match(errors, /no path was given, so new is not possible/v);
  assert.equal(placed.placed, 'failed');
}

/** Clause: lead/tenet-require-adds-a-stated-clause-to-the-contract-that-governs (a malformed sentence asks no model). */
async function checkInvalidSentence(): Promise<void> {
  const plan = planSteps({ steps: [] });
  const { model, placed } = await runPlace({ contracts: [MONEY], files: FILES, plan, sentence: 'Refunds are capped' });

  assert.ok(placed.placed === 'invalid');

  const problems = placed.problems.join('\n');

  assert.match(problems, /must end with a full stop/v);
  assert.equal(model.jobs.length, 0);
}

void describe('require', () => {
  void it('adds the sentence byte for byte as a stated clause', async () => await checkByteForByte());
  void it('keeps a contradicted derived clause and asks whether to drop it', async () => await checkContradictedDerived());
  void it('never drops a stated clause, nor raises a conflict with an observed one', async () => await checkStatedKept());
  void it('turns a contradiction with a stated clause into a question', async () => await checkContradictionAsks());
  void it("files an exception under the contract's Scope notes", async () => await checkExceptionToNotes());
  void it('drafts a new contract for the path that starts with the sentence', async () => await checkNewContract());
  void it('refuses a new contract when no path was given', async () => await checkNewNeedsPath());
  void it('returns the problems of a malformed sentence without asking a model', async () => await checkInvalidSentence());
});
