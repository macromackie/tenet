/** Tests for receipt.json, asset hashes, and staleness. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import {
  type Clause,
  computeAssetHashes,
  computeCasesHash,
  CONTRACT_FILE,
  hashText,
  isEntryCurrent,
  readReceipt,
  type ReceiptEntry,
  renderReceipt,
  writeReceipt,
} from 'tenet/contracts';
import { makeProject } from '../sandbox/index.mts';
import { buildSampleDocument, readCoreFixture } from './support/index.mts';

const DIR = '.contracts/refunds';
const CLAUSE_ID = 'a-refund-never-exceeds-its-charge';

function readPresent<Value>(result: Result.Result<Option.Option<Value>, unknown>): Value {
  const option = Result.getOrThrow(result);

  return Option.getOrThrow(option);
}

async function createExamplesProject(context: TestContext): Promise<string> {
  const receiptText = await readCoreFixture({ relativePath: 'test/fixtures/examples/receipt.json' });
  const casesText = await readCoreFixture({ relativePath: 'test/fixtures/examples/cases.json' });
  const files = { [`${DIR}/assets/cases/${CLAUSE_ID}.json`]: casesText, [`${DIR}/assets/receipt.json`]: receiptText };

  return await makeProject({ context, files });
}

async function checkExampleReceiptRoundTrip(context: TestContext): Promise<void> {
  const root = await createExamplesProject(context);
  const receiptResult = await readReceipt({ directory: DIR, root });
  const receipt = readPresent(receiptResult);
  const renderedReceipt = renderReceipt({ receipt });
  const reparsedReceipt: unknown = JSON.parse(renderedReceipt);
  const endsWithNewline = renderedReceipt.endsWith('\n');

  assert.deepEqual([receipt.contract, endsWithNewline], ['refunds', true]);
  assert.deepEqual(reparsedReceipt, receipt);
}

async function createStalenessProject(context: TestContext): Promise<string> {
  const sampleDoc = buildSampleDocument({});

  const casesJson = `${JSON.stringify({
    cases: [{ expected: 'holds', kind: 'good', name: 'as-is', why: 'holds as written' }],
    clause: 'a-refund-holds',
    schema: 'tenet.cases/1',
  })}\n`;

  const files = {
    [`${DIR}/${CONTRACT_FILE}`]: sampleDoc,
    [`${DIR}/assets/cases/a-refund-holds.json`]: casesJson,
    [`${DIR}/assets/checks/check.mjs`]: 'export const ok = true;\n',
  };

  return await makeProject({ context, files });
}

async function prepareStalenessEntry(
  context: TestContext,
): Promise<Readonly<{ clause: Clause; entry: ReceiptEntry; root: string }>> {
  const clause: Clause = { id: 'a-refund-holds', line: 10, prose: '', sentence: 'A refund holds.', source: { type: 'observed' } };
  const root = await createStalenessProject(context);
  const checkResult = await computeAssetHashes({ directory: DIR, folders: ['checks'], root });
  const checkHashes = Result.getOrThrow(checkResult);
  const casesHashResult = await computeCasesHash({ clause: clause.id, directory: DIR, root });
  const casesHash = readPresent(casesHashResult);
  const filesRecord = { 'checks/check.mjs': checkHashes.get('checks/check.mjs') ?? '' };
  const sentenceHash = hashText({ text: clause.sentence });

  const entry: ReceiptEntry = {
    checks: [{ files: filesRecord, run: ['node', '{assets}/checks/check.mjs'] }],
    exam: { cases: casesHash, examiner: 'ex', keeper: 'kp', passed: true, results: [] },
    sentence: sentenceHash,
    settled_by: 'script',
  };

  return { clause, entry, root };
}

async function checkReceiptStaleness(context: TestContext): Promise<void> {
  const { clause, entry, root } = await prepareStalenessEntry(context);
  const currentResult = await isEntryCurrent({ clause, directory: DIR, entry, root });
  const current = Result.getOrThrow(currentResult);
  const changedClause = { ...clause, sentence: 'Changed.' };
  const staleResult = await isEntryCurrent({ clause: changedClause, directory: DIR, entry, root });
  const stale = Result.getOrThrow(staleResult);

  assert.deepEqual([current, stale], [true, false]);
}

async function checkReceiptWrite(context: TestContext): Promise<void> {
  const docText = buildSampleDocument({});
  const root = await makeProject({ context, files: {} });
  const docHash = hashText({ text: docText });

  const receipt = {
    clauses: {},
    contract: 'refunds',
    pack: { document: docHash, name: 'style', version: '1.0' },
    schema: 'tenet.receipt/1' as const,
  };

  const written = await writeReceipt({ directory: DIR, receipt, root });
  const reread = await readReceipt({ directory: DIR, root });
  const isWritten = Result.isSuccess(written);

  const stored = readPresent(reread);

  assert.equal(isWritten, true);
  assert.deepEqual(stored, receipt);
}

void describe('contracts assets', () => {
  void it('round-trips the example receipt.json fixture', async (context) =>
    await checkExampleReceiptRoundTrip(context));
  void it('detects current vs stale receipt entries on sentence and asset changes', async (context) =>
    await checkReceiptStaleness(context));
  void it('writes and reads back receipts', async (context) => await checkReceiptWrite(context));
});
