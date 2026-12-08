/** Tests for `tenet check` clause states, standings, script-only model withholding, and source snippets. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { deriveClauseId } from 'tenet/contracts';
import { canCallModel } from 'tenet/engine';
import type { Event } from 'tenet/protocol';
import { exitCode } from 'tenet/report';
import { makeProject } from '../sandbox/index.mts';
import {
  buildContractFiles,
  buildTestEnvironment,
  readProjectFile,
  runTestCheck,
} from './support/index.mts';

const UNEXAMINED_TEXT = 'Never drops a header.';
const UNEXAMINED_ID = deriveClauseId({ sentence: UNEXAMINED_TEXT });
const FAILED_EXAM_TEXT = 'Always signs cookies.';
const FAILED_EXAM_ID = deriveClauseId({ sentence: FAILED_EXAM_TEXT });
const STALE_TEXT = 'Rejects expired tokens.';
const STALE_ID = deriveClauseId({ sentence: STALE_TEXT });
const SCRIPT_TEXT = 'Exports a version constant.';
const SCRIPT_ID = deriveClauseId({ sentence: SCRIPT_TEXT });
const OBSERVED_TEXT = 'Returns 200 on health check.';
const OBSERVED_ID = deriveClauseId({ sentence: OBSERVED_TEXT });
const READING_TEXT = 'Logs structured errors.';
const READING_ID = deriveClauseId({ sentence: READING_TEXT });

function buildTwentyFiveLines(): string {
  const lines: string[] = [];

  for (let index = 1; index <= 25; index += 1) {
    const label = String(index);

    lines.push(`line-${label}`);
  }

  return lines.join('\n');
}

function buildScriptAndObservedEvents(): readonly Event[] {
  const manyLines = buildTwentyFiveLines();

  return [
    {
      by: 'script',
      check: { exit: 1, ms: 12, output: manyLines, run: ['sh', '{assets}/checks/ver.sh'] },
      clause: SCRIPT_ID,
      contract: 'svc',
      cost_usd: 0,
      event: 'clause',
      findings: [],
      state: 'violated',
    },
    {
      by: 'script',
      clause: OBSERVED_ID,
      contract: 'svc',
      cost_usd: 0,
      event: 'clause',
      findings: [{ label: 'health status changed', line: 3, path: 'src/app.ts' }],
      state: 'violated',
    },
    { cost_usd: 0, event: 'done', ok: true, requests: 0 },
  ];
}

async function checkStandingsSkipUnreadyClausesWithoutStartingRunner(context: TestContext): Promise<void> {
  const apiFiles = buildContractFiles({
    clauses: [
      { sentence: UNEXAMINED_TEXT },
      { exam: { passed: false, settledBy: 'reading' }, sentence: FAILED_EXAM_TEXT },
      { exam: { passed: true, receiptSentence: 'Old wording before edit.', settledBy: 'reading' }, sentence: STALE_TEXT },
    ],
    governs: 'src/**',
    name: 'api',
  });

  const root = await makeProject({ context, files: { ...apiFiles, 'src/server.ts': 'export const ok = true;\n' } });
  const { calls, report } = await runTestCheck({ includeAll: true, root });
  const reasons = report.contracts[0]?.clauses.map((clause) => [clause.id, clause.state, clause.reason]);
  const code = exitCode({ report });

  assert.deepEqual(
    [calls.length, code, reasons],
    [
      0,
      2,
      [
        [UNEXAMINED_ID, 'unverified', 'not_examined'],
        [FAILED_EXAM_ID, 'unverified', 'exam_failed'],
        [STALE_ID, 'unverified', 'receipt_stale'],
      ],
    ],
  );
}

type ReadScriptSummaryInput = Readonly<{
  report: Awaited<ReturnType<typeof runTestCheck>>['report'];
  sourceLine: Option.Option<string>;
  verdicts: Option.Option<string>;
}>;

type ClausePairInput = Readonly<{
  clauses: Awaited<ReturnType<typeof runTestCheck>>['report']['contracts'][number]['clauses'];
}>;

function summarizeClausePair({ clauses }: ClausePairInput): readonly unknown[] {
  const [scriptClause, observedClause] = clauses;
  const firstFinding = scriptClause?.findings[0];
  const output = firstFinding?.output ?? '';
  const lineCount = output.trimEnd().split('\n').length;

  return [
    scriptClause?.state,
    firstFinding?.path,
    lineCount,
    output.startsWith('line-6'),
    observedClause?.state,
    observedClause?.reason,
  ];
}

function summarizeScriptAndObserved({ report, sourceLine, verdicts }: ReadScriptSummaryInput): readonly unknown[] {
  const clauses = report.contracts[0]?.clauses ?? [];
  const pairSummary = summarizeClausePair({ clauses });
  const hasObservedCached = Option.isSome(verdicts) && verdicts.value.includes(OBSERVED_ID);

  return [exitCode({ report }), ...pairSummary, Option.getOrElse(sourceLine, () => ''), hasObservedCached];
}

async function createScriptAndObservedProject(context: TestContext): Promise<string> {
  const svcFiles = buildContractFiles({
    clauses: [
      { checkPath: 'checks/ver.sh', exam: { settledBy: 'script' }, sentence: SCRIPT_TEXT },
      { checkPath: 'checks/obs.sh', exam: { settledBy: 'script' }, sentence: OBSERVED_TEXT, source: { type: 'observed' } },
    ],
    governs: 'src/**',
    name: 'svc',
  });

  return await makeProject({
    context,
    files: { ...svcFiles, 'src/app.ts': 'const a = 1;\nconst b = 2;\nexport const version = a + b;\n' },
  });
}

async function checkScriptCheckTailAndObservedOverruleAndAllowModelFalse(context: TestContext): Promise<void> {
  const root = await createScriptAndObservedProject(context);
  const events = buildScriptAndObservedEvents();
  const { calls, engine, report } = await runTestCheck({ events, includeAll: true, root });
  const sources = await engine.readSources({ report });
  const sourceLine = sources.readLine({ line: 3, path: 'src/app.ts' });
  const verdicts = await readProjectFile({ path: '.tenet/verdicts.jsonl', root });
  const firstCall = calls[0];
  const needsModel = firstCall !== undefined && canCallModel({ request: firstCall.request });
  const summary = summarizeScriptAndObserved({ report, sourceLine, verdicts });

  assert.deepEqual(
    [firstCall?.allowModel, needsModel, ...summary],
    [false, false, 1, 'violated', '.contracts/svc/assets/checks/ver.sh', 20, true, 'unverified', 'behavior_changed', 'export const version = a + b;', false],
  );
}

async function checkNoModelAndCheckError(context: TestContext): Promise<void> {
  const logsFiles = buildContractFiles({
    clauses: [{ exam: { settledBy: 'reading' }, sentence: READING_TEXT }],
    governs: 'src/**',
    name: 'logs',
  });

  const root = await makeProject({ context, files: { ...logsFiles, 'src/log.ts': 'export const log = () => {};\n' } });
  const noKeyEnv = buildTestEnvironment({ hasModelKey: false });

  const noKey = await runTestCheck({
    environment: noKeyEnv,
    events: [
      { by: 'none', clause: READING_ID, contract: 'logs', cost_usd: 0, event: 'clause', findings: [], reason: 'no_model', state: 'unverified' },
      { cost_usd: 0, event: 'done', ok: true, requests: 0 },
    ],
    includeAll: true,
    root,
  });

  const fault = await runTestCheck({
    events: [
      { by: 'script', clause: READING_ID, contract: 'logs', cost_usd: 0, event: 'clause', findings: [], reason: 'check_error', state: 'unverified' },
      { cost_usd: 0, event: 'done', ok: true, requests: 0 },
    ],
    includeAll: true,
    root,
  });

  const mentionsKey = noKey.report.next.some((step) => step.why.includes('OPENROUTER_API_KEY'));
  const faultCode = exitCode({ report: fault.report });
  const suggestsScan = fault.report.next.some((step) => step.command === 'tenet scan');

  assert.deepEqual(
    [
      noKey.calls.length,
      noKey.calls[0]?.allowModel,
      noKey.report.contracts[0]?.clauses[0]?.reason,
      mentionsKey,
      fault.report.contracts[0]?.clauses[0]?.reason,
      faultCode,
      suggestsScan,
    ],
    [1, false, 'no_model', true, 'check_error', 2, true],
  );
}

void describe('engine check states and decisions', () => {
  void it('marks unexamined, failed-exam, and stale clauses unverified without starting a runner', async (context) =>
    await checkStandingsSkipUnreadyClausesWithoutStartingRunner(context));
  void it('trims failing script output to 20 lines, overrules observed failures, withholds model key, and reads sources', async (context) =>
    await checkScriptCheckTailAndObservedOverruleAndAllowModelFalse(context));
  void it('marks reading clauses no_model without key and exits 2 with tenet scan on check_error', async (context) =>
    await checkNoModelAndCheckError(context));
});
