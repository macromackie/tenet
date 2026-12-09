/** Tests for `tenet scan`: embedded pack sync, streamed contract/receipt edits, protected clauses, and budget exhaustion. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { deriveClauseId, hashText } from 'tenet/contracts';
import type { Event } from 'tenet/protocol';
import { exitCode } from 'tenet/report';
import { makeProject } from '../sandbox/index.mts';
import { buildContractFiles, readProjectFile, runTestCheck } from './support/index.mts';

const STATED_SENTENCE = 'Never logs raw credentials.';
const STATED_ID = deriveClauseId({ sentence: STATED_SENTENCE });
const PACK_SENTENCE = 'Follows pack security baseline.';
const PACK_ID = deriveClauseId({ sentence: PACK_SENTENCE });
const OBSERVED_SENTENCE = 'Retries idempotent reads once.';
const OBSERVED_ID = deriveClauseId({ sentence: OBSERVED_SENTENCE });
const UPDATED_SENTENCE = 'Retries idempotent reads twice.';

function buildMixedScanEvents(): readonly Event[] {
  return [
    {
      change: { replace_clause: { id: STATED_ID, sentence: 'Try to overwrite stated.', source: { type: 'observed' } } },
      event: 'contract',
      name: 'auth',
    },
    { change: { drop_clause: { id: PACK_ID } }, event: 'contract', name: 'auth' },
    {
      change: { replace_clause: { id: OBSERVED_ID, sentence: UPDATED_SENTENCE, source: { type: 'observed' } } },
      event: 'contract',
      name: 'auth',
    },
    {
      clause: OBSERVED_ID,
      contract: 'auth',
      entry: { checks: [], sentence: hashText({ text: UPDATED_SENTENCE }), settled_by: 'reading' },
      event: 'receipt',
    },
    { event: 'piece', kind: 'boundary', path: 'src/' },
    { cost_usd: 0.05, event: 'done', ok: true, requests: 2 },
  ];
}

async function checkScanSyncsEmbeddedPacksBeforeRunningJob(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pyproject.toml': '[project]\nname = "demo"\n' } });
  const events: readonly Event[] = [{ cost_usd: 0, event: 'done', ok: true, requests: 0 }];
  const { calls, report } = await runTestCheck({ events, mode: 'scan', root });
  const toml = await readProjectFile({ path: 'tenet.toml', root });
  const hasPackToml = Option.isSome(toml) && toml.value.includes('[pack]');
  const hasTomlChange = report.changes.some((change) => change.path === 'tenet.toml' && change.action === 'created');
  const firstCall = calls[0];
  const code = exitCode({ report });

  assert.deepEqual(
    [code, hasPackToml, hasTomlChange, firstCall?.request.job, (firstCall?.request.contracts.length ?? 0) > 0],
    [0, true, true, 'scan', true],
  );
}

type ReadDiskFlagsInput = Readonly<{ root: string }>;

async function readContractSentenceFlags({ root }: ReadDiskFlagsInput): Promise<readonly [boolean, boolean, boolean]> {
  const onDisk = await readProjectFile({ path: '.contracts/auth/CONTRACT.md', root });
  const diskText = Option.getOrElse(onDisk, () => '');

  return [diskText.includes(STATED_SENTENCE), diskText.includes(PACK_SENTENCE), diskText.includes(UPDATED_SENTENCE)];
}

async function checkScanAppliesStreamedEditsAndRefusesProtectedClauses(context: TestContext): Promise<void> {
  const authFiles = buildContractFiles({
    clauses: [
      { sentence: STATED_SENTENCE, source: { by: 'Alex', on: '2026-04-17', type: 'stated' } },
      { sentence: PACK_SENTENCE, source: { type: 'pack' } },
      { checkPath: 'checks/obs.sh', exam: { settledBy: 'script' }, sentence: OBSERVED_SENTENCE, source: { type: 'observed' } },
    ],
    governs: 'src/**',
    name: 'auth',
  });

  const root = await makeProject({
    context,
    files: { ...authFiles, 'src/app.ts': 'export const run = () => 1;\n', 'tenet.toml': '[pack]\nuse = []\n' },
  });

  const events = buildMixedScanEvents();
  const { report } = await runTestCheck({ events, mode: 'scan', root });
  const contractChange = report.changes.find((change) => change.path === '.contracts/auth/CONTRACT.md');
  const receiptChange = report.changes.find((change) => change.path === '.contracts/auth/assets/receipt.json');
  const [hasStated, hasPack, hasUpdated] = await readContractSentenceFlags({ root });

  assert.deepEqual(
    [
      report.failure?.code,
      contractChange?.clause?.before,
      contractChange?.clause?.after,
      receiptChange?.what,
      hasStated,
      hasPack,
      hasUpdated,
      report.pieces[0]?.path,
    ],
    ['protocol', OBSERVED_SENTENCE, UPDATED_SENTENCE, "dropped the clause's exam", true, true, true, 'src/'],
  );
}

async function checkEmptySurveyBudgetExhaustionFailsWithExit3(context: TestContext): Promise<void> {
  const root = await makeProject({
    context,
    files: { 'src/app.ts': 'export const ok = true;\n', 'tenet.toml': '[pack]\nuse = []\n' },
  });

  const events: readonly Event[] = [{ cost_usd: 1.5, event: 'done', ok: true, requests: 4 }];
  const { report } = await runTestCheck({ budgetUsd: 1, events, mode: 'scan', root });
  const code = exitCode({ report });

  assert.deepEqual([report.contracts.length, report.failure?.code, code], [0, 'budget', 3]);
}

void describe('engine scan and pack sync', () => {
  void it('syncs embedded packs and writes tenet.toml [pack] use before starting scan', async (context) =>
    await checkScanSyncsEmbeddedPacksBeforeRunningJob(context));
  void it('applies streamed contract/receipt edits, records dropped exam, and refuses stated/pack clause edits', async (context) =>
    await checkScanAppliesStreamedEditsAndRefusesProtectedClauses(context));
  void it('fails with code budget and exit 3 when scan spends its budget with zero contracts', async (context) =>
    await checkEmptySurveyBudgetExhaustionFailsWithExit3(context));
});
