/** Tests for `.tenet/verdicts.jsonl` verdict caching, key invalidation, and unverified non-caching. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result, Schema } from 'effect';
import { deriveClauseId } from 'tenet/contracts';
import type { Event } from 'tenet/protocol';
import { makeProject } from '../sandbox/index.mts';
import {
  buildContractFiles,
  buildTestEnvironment,
  readProjectFile,
  runTestCheck,
  writeFiles,
} from './support/index.mts';

const CLAUSE_TEXT = 'Always validates the request signature.';
const CLAUSE_ID = deriveClauseId({ sentence: CLAUSE_TEXT });

function buildHoldEvents(): readonly Event[] {
  return [
    { by: 'reading', clause: CLAUSE_ID, contract: 'sig', cost_usd: 0.01, event: 'clause', findings: [], state: 'holds' },
    { cost_usd: 0.01, event: 'done', ok: true, requests: 1 },
  ];
}

async function createCacheFixture(context: TestContext): Promise<string> {
  const sigFiles = buildContractFiles({
    clauses: [{ exam: { settledBy: 'reading' }, sentence: CLAUSE_TEXT }],
    governs: 'src/**',
    name: 'sig',
  });

  return await makeProject({ context, files: { ...sigFiles, 'src/verify.ts': 'export const verify = () => true;\n' } });
}

const JsonObject = Schema.Record(Schema.String, Schema.Unknown);
const RecordJson = Schema.fromJsonString(JsonObject);
const decodeRecordJson = Schema.decodeUnknownResult(RecordJson, { onExcessProperty: 'error' });

type InspectVerdictInput = Readonly<{ raw: Option.Option<string> }>;

function inspectFirstVerdictLine({ raw }: InspectVerdictInput): readonly [readonly string[], boolean, unknown] {
  const text = Option.getOrElse(raw, () => '');
  const firstLine = text.trim().split('\n')[0] ?? '{}';
  const decoded = decodeRecordJson(firstLine);
  const parsed = Result.getOrThrow(decoded);
  const { key, reason } = parsed;
  const hasBlakeKey = typeof key === 'string' && key.startsWith('blake3:');

  return [Object.keys(parsed), hasBlakeKey, reason];
}

async function checkVerdictJsonlFormatAndCacheHit(context: TestContext): Promise<void> {
  const root = await createCacheFixture(context);

  const first = await runTestCheck({
    events: [
      {
        by: 'reading',
        clause: CLAUSE_ID,
        contract: 'sig',
        cost_usd: 0.02,
        event: 'clause',
        findings: [{ label: 'missing hmac check', line: 1, path: 'src/verify.ts' }],
        state: 'violated',
      },
      { cost_usd: 0.02, event: 'done', ok: true, requests: 1 },
    ],
    includeAll: true,
    root,
  });

  const verdictsRaw = await readProjectFile({ path: '.tenet/verdicts.jsonl', root });
  const [keys, hasBlakeKey, reason] = inspectFirstVerdictLine({ raw: verdictsRaw });
  const second = await runTestCheck({ includeAll: true, root });

  assert.deepEqual(
    [keys, hasBlakeKey, reason, first.report.contracts[0]?.clauses[0]?.cached, second.calls.length, second.report.contracts[0]?.clauses[0]?.cached, second.report.summary.cost_usd],
    [['by', 'clause', 'contract', 'findings', 'key', 'reason', 'state'], true, null, false, 0, true, 0],
  );
  assert.deepEqual(second.report.contracts[0]?.clauses[0]?.findings, first.report.contracts[0]?.clauses[0]?.findings);
}

async function checkCacheMissesOnFileEditAndModelChange(context: TestContext): Promise<void> {
  const root = await createCacheFixture(context);
  const events = buildHoldEvents();

  await runTestCheck({ events, includeAll: true, root });
  await writeFiles({ files: { 'src/verify.ts': 'export const verify = () => false;\n' }, root });

  const afterEdit = await runTestCheck({ events, includeAll: true, root });
  const otherModelEnv = buildTestEnvironment({ models: { keeper: 'other/keeper-model' } });
  const otherModel = await runTestCheck({ environment: otherModelEnv, events, includeAll: true, root });

  assert.deepEqual([afterEdit.calls.length, otherModel.calls.length], [1, 1]);
}

async function checkUnverifiedVerdictsNeverCreateCacheFile(context: TestContext): Promise<void> {
  const root = await createCacheFixture(context);

  await runTestCheck({
    events: [
      { by: 'second_reader', clause: CLAUSE_ID, contract: 'sig', cost_usd: 0.01, event: 'clause', findings: [], reason: 'disagreement', state: 'unverified' },
      { cost_usd: 0.01, event: 'done', ok: true, requests: 1 },
    ],
    includeAll: true,
    root,
  });

  const verdicts = await readProjectFile({ path: '.tenet/verdicts.jsonl', root });
  const isMissing = Option.isNone(verdicts);

  assert.equal(isMissing, true);
}

void describe('engine verdict cache', () => {
  void it('writes verdicts.jsonl with 7 sorted keys and reuses matching cached verdicts with zero cost', async (context) =>
    await checkVerdictJsonlFormatAndCacheHit(context));
  void it('invalidates cached verdicts when a governed file or deciding keeper model changes', async (context) =>
    await checkCacheMissesOnFileEditAndModelChange(context));
  void it('never writes verdicts.jsonl when only unverified verdicts occur', async (context) =>
    await checkUnverifiedVerdictsNeverCreateCacheFile(context));
});
