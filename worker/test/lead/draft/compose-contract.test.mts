/** Tests of drafting: what a draft prompt holds, and which submissions the lead rejects. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { deriveClauseId } from '../../../protocol/index.mts';
import { buildContract, buildDraftSubmit, type PlayedJob, type ScriptStep } from '../survey/index.mts';
import { buildFilePiece, type ComposeRun, planByJob, runCompose } from './index.mts';

type ReadErrorsInput = { readonly jobs: readonly PlayedJob[] };

type RunRefundInput = { readonly isPrivate?: boolean; readonly steps: readonly ScriptStep[] };

type ReadHeadingsInput = { readonly all: ComposeRun['all'] };

type BuildRefundSubmitInput = { readonly governs: readonly string[] };

const ROUND_SENTENCE = 'round() keeps two decimals.';
const MONEY_SENTENCE = 'Money never holds a negative amount.';
const REFUND_SENTENCE = 'A refund never exceeds its charge.';
const FILES = [['src/money.txt', 'MONEY-SOURCE'], ['src/round.txt', 'ROUND-SOURCE'], ['src/refund.txt', 'REFUND-SOURCE']] as const;

/** Every tool error of every job, one per line. */
function readErrors({ jobs }: ReadErrorsInput): string {
  return jobs.flatMap((job) => job.errors).join('\n');
}

/** Drafts the refund piece alone with the given steps. */
async function runRefund({ isPrivate = false, steps }: RunRefundInput): ReturnType<typeof runCompose> {
  const piece = buildFilePiece({ kind: 'function', path: 'src/refund.txt' });
  const jobSteps = new Map([['draft-src/refund.txt', steps]]);
  const plan = planByJob({ steps: jobSteps });

  return await runCompose({ files: FILES, isPrivate, order: [piece], plan });
}

function buildRefundSubmit({ governs }: BuildRefundSubmitInput): ScriptStep {
  return buildDraftSubmit({ clauses: [[REFUND_SENTENCE, 'derived', 'the doc comment on refund()']], governs, kind: 'function', name: 'refund' });
}

const MONEY_CLAUSE = { id: 'money-never-holds-a-negative-amount', line: 5, prose: '', sentence: MONEY_SENTENCE, source: { type: 'observed' } } as const;
const MONEY = buildContract({ clauses: [MONEY_CLAUSE], governed: ['src/money.txt'], governs: ['src/money.txt'], name: 'money' });

/** Drafts round, then refund, which imports round and the existing money contract. */
async function runRefundAfterRound(): ReturnType<typeof runCompose> {
  const round = buildFilePiece({ kind: 'function', path: 'src/round.txt' });
  const refund = buildFilePiece({ kind: 'function', links: [{ piece: 'src/round.txt' }, { contract: 'money' }], path: 'src/refund.txt' });
  const roundSubmit = buildDraftSubmit({ clauses: [[ROUND_SENTENCE, 'observed', '']], governs: ['src/round.txt'], kind: 'function', name: 'round' });
  const refundSubmit = buildRefundSubmit({ governs: ['src/refund.txt'] });
  const steps = new Map([['draft-src/round.txt', [roundSubmit]], ['draft-src/refund.txt', [refundSubmit]]]);
  const plan = planByJob({ steps });

  return await runCompose({ contracts: [MONEY], files: FILES, order: [round, refund], plan });
}

/** Clause: lead/the-lead-visits-pieces-from-the-leaves-of-the-import-graph (the prompt holds contracts, not source). */
async function checkImportSourceHidden(): Promise<void> {
  const { all, model } = await runRefundAfterRound();
  const message = model.jobs.at(1)?.input.message ?? '';
  const hasRound = message.includes(ROUND_SENTENCE);
  const hasMoney = message.includes(MONEY_SENTENCE);

  assert.equal(all.composed.length, 2);
  assert.match(message, /REFUND-SOURCE/v);
  assert.ok(hasRound);
  assert.ok(hasMoney);
  assert.doesNotMatch(message, /ROUND-SOURCE/v);
  assert.doesNotMatch(message, /MONEY-SOURCE/v);
}

/** Clause: lead/tenet-scan-drafts-one-contract-for-each-piece-and-marks-every (a stated clause is refused). */
async function checkStatedRejected(): Promise<void> {
  const stated = buildDraftSubmit({ clauses: [[REFUND_SENTENCE, 'stated', '']], governs: ['src/refund.txt'], kind: 'function', name: 'refund' });
  const good = buildRefundSubmit({ governs: ['src/refund.txt'] });
  const { all, model, record } = await runRefund({ steps: [stated, good] });
  const errors = readErrors({ jobs: model.jobs });
  const sources = all.composed.flatMap((entry) => entry.contract.clauses.map((clause) => clause.source.type));
  const emitted = JSON.stringify(record.events);

  // The tool's JSON Schema allows only derived and observed, so the runtime refuses a stated source before the lead's own check.
  assert.match(errors, /source must be one of \["derived","observed"\]/v);
  assert.deepEqual(sources, ['derived']);
  assert.doesNotMatch(emitted, /"stated"/v);
}

/** Clause: lead/tenet-scan-drafts-one-contract-for-each-piece-and-marks-every (governs covers exactly the piece). */
async function checkGovernsExact(): Promise<void> {
  const wider = buildRefundSubmit({ governs: ['src/**'] });
  const narrower = buildRefundSubmit({ governs: ['src/other.txt'] });
  const exact = buildRefundSubmit({ governs: ['src/refund.txt'] });
  const { all, model } = await runRefund({ steps: [wider, narrower, exact] });
  const errors = readErrors({ jobs: model.jobs });
  const governs = all.composed.map((entry) => entry.contract.governs);

  assert.match(errors, /governs is wider than the piece: it also matches src\/money\.txt/v);
  assert.match(errors, /governs leaves out files of the piece: src\/refund\.txt/v);
  assert.deepEqual(governs, [['src/refund.txt']]);
}

/** Clause: lead/tenet-scan-drafts-one-contract-for-each-piece-and-marks-every (derived names its evidence). */
async function checkSourcesEvidence(): Promise<void> {
  const bare = buildDraftSubmit({ clauses: [[REFUND_SENTENCE, 'derived', '']], governs: ['src/refund.txt'], kind: 'function', name: 'refund' });
  const observedFrom = buildDraftSubmit({ clauses: [[REFUND_SENTENCE, 'observed', 'a test']], governs: ['src/refund.txt'], kind: 'function', name: 'refund' });
  const { all, model } = await runRefund({ steps: [bare, observedFrom] });
  const errors = readErrors({ jobs: model.jobs });

  assert.match(errors, /is derived, so name its evidence in from/v);
  assert.match(errors, /is observed, so from must be empty/v);
  assert.equal(all.composed.length, 0);
}

const SECOND_SENTENCE = 'refund() rejects a negative amount with InvalidAmount.';

const TWO_CLAUSES = buildDraftSubmit({
  clauses: [[REFUND_SENTENCE, 'derived', 'the doc comment on refund()'], [SECOND_SENTENCE, 'observed', '']],
  governs: ['src/refund.txt'],
  kind: 'function',
  name: 'refund',
});

const EXPECTED_IDS = [REFUND_SENTENCE, SECOND_SENTENCE].map((sentence) => deriveClauseId({ sentence }));

/** The heading line of each clause of the first drafted contract, read from its document by the clause's line. */
function readHeadings({ all }: ReadHeadingsInput): readonly string[] {
  const contract = all.composed.at(0)?.contract;
  const lines = contract?.document.split('\n') ?? [];
  const clauses = contract?.clauses ?? [];

  return clauses.map((clause) => lines.at(clause.line - 1) ?? '');
}

/** Clause: lead/tenet-scan-drafts-one-contract-for-each-piece-and-marks-every (a create change with matching ids). */
async function checkCreateEvent(): Promise<void> {
  const { all, record } = await runRefund({ steps: [TWO_CLAUSES] });
  const contract = all.composed.at(0)?.contract;
  const ids = contract?.clauses.map((clause) => clause.id);
  const headings = readHeadings({ all });
  const first = record.events.at(0);
  const event = JSON.stringify(first);

  assert.match(event, /^\{"change":\{"create":/v);
  assert.deepEqual(ids, EXPECTED_IDS);
  assert.deepEqual(headings, [`## ${REFUND_SENTENCE}`, `## ${SECOND_SENTENCE}`]);
  assert.equal(contract?.dir, '.contracts/refund');
}

/** Clause: commands/private-keeps-every-tenet-file-under-the-state-directory-and (a private draft's folder). */
async function checkPrivateFolder(): Promise<void> {
  const { all, record } = await runRefund({ isPrivate: true, steps: [TWO_CLAUSES] });
  const contract = all.composed.at(0)?.contract;
  const first = record.events.at(0);
  const event = JSON.stringify(first);

  assert.equal(contract?.dir, '.tenet/private/.contracts/refund');
  assert.match(event, /"dir":"\.tenet\/private\/\.contracts\/refund"/v);
}

/** Clause: lead/every-piece-of-code-is-one-of-four-kinds-or-is-exempt-with-a (a draft keeps the sorted kind). */
async function checkKindKept(): Promise<void> {
  const machine = buildDraftSubmit({ clauses: [[REFUND_SENTENCE, 'observed', '']], governs: ['src/refund.txt'], kind: 'machine', name: 'refund' });
  const { all, model } = await runRefund({ steps: [machine] });
  const errors = readErrors({ jobs: model.jobs });

  assert.match(errors, /function/v);
  assert.equal(all.composed.length, 0);
  assert.equal(all.failure._tag, 'Some');
}

void describe('draft', () => {
  void it("shows the contracts of a piece's imports and never their source", async () => await checkImportSourceHidden());
  void it('rejects a stated clause', async () => await checkStatedRejected());
  void it('rejects governs wider or narrower than the piece', async () => await checkGovernsExact());
  void it('needs evidence for a derived clause and none for an observed one', async () => await checkSourcesEvidence());
  void it('emits a create change whose ids and lines match the document', async () => await checkCreateEvent());
  void it('rejects a kind other than the sorted one', async () => await checkKindKept());
  void it('puts a private contract under the state directory', async () => await checkPrivateFolder());
});
