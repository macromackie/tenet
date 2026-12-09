/**
 * End-to-end tests running the compiled `bin/tenet` CLI (or `bun src/tenet.mts` when not yet built) on a real git
 * repository: replayed `clamp-scan` (`scan` -> cached `check` -> planted bug `check`) and empty-survey budget
 * exhaustion against the local fake OpenRouter provider.
 */
import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import type { Report } from 'tenet/report';
import { type FakeTurn, startFakeProvider, TEST_PRICES } from '../agent/index.mts';
import { validateJsonSchema } from '../report/index.mts';
import { CLAMP_SOURCE, type ClampProject, createClampProject } from './create-clamp-project.mts';
import { isRegularFile } from './is-regular-file.mts';
import { runTenetJson } from './run-tenet-json.mts';

const CORE_DIR = resolve(import.meta.dirname, '../..');
const CLAMP_RECORDING = resolve(CORE_DIR, 'test/fixtures/clamp-scan');
const REPORT_SCHEMA_PATH = resolve(CORE_DIR, 'schemas/report.schema.json');

const CLAMP_EXAMINER_MODEL = 'google/gemini-3.8-flash';
const STUB_MODEL = 'test/model';
const STUB_EXAMINER_MODEL = 'test/examiner';
const STUB_BUDGET_USD = 0.01;
const STUB_TURN_COST_USD = 0.02;

const STUB_EMPTY_SURVEY_TURN = {
  call: { arguments: { not_code: ['package.json'], pieces: [] }, tool: 'submit' },
  reportedUsd: STUB_TURN_COST_USD,
} as const satisfies FakeTurn;

const EXPECTED_HOLDING_STATES = ['holds', 'holds', 'holds', 'holds', 'holds', 'holds'] as const;
const CACHED_CLAUSES = 6;
const EXIT_VIOLATED = 1;
const EXIT_UNSETTLED = 2;
const EXIT_FAILED = 3;

type ReplayCheckInput = Readonly<{ extraEnv: Readonly<Record<string, string>>; project: ClampProject }>;
type AssertBudgetOutcomeInput = Readonly<{ code: number; report: Report; schema: unknown; stderr: string; value: unknown }>;

function readClauseStates(report: Report): readonly string[] {
  const [first] = report.contracts;

  if (first === undefined) {
    return [];
  }

  return first.clauses.map((clause) => clause.state);
}

async function assertScanFilesExist(project: ClampProject): Promise<void> {
  const receiptPath = join(project.root, '.contracts/clamp-range/assets/receipt.json');
  const gitignorePath = join(project.root, '.tenet/.gitignore');
  const hasReceipt = await isRegularFile(receiptPath);
  const hasGitignore = await isRegularFile(gitignorePath);

  assert.equal(hasReceipt, true);
  assert.equal(hasGitignore, true);
}

async function assertScanResult({ extraEnv, project }: ReplayCheckInput): Promise<void> {
  const scanned = await runTenetJson({ args: ['scan'], extraEnv, project });
  const states = readClauseStates(scanned.report);

  // The keeper raised one question about NaN, so scan ends with a question open (exit 2).
  assert.equal(scanned.code, EXIT_UNSETTLED, scanned.stderr);
  assert.deepEqual(states, EXPECTED_HOLDING_STATES);
  assert.equal(scanned.report.summary.questions, 1);

  await assertScanFilesExist(project);
}

async function assertCachedCheck({ extraEnv, project }: ReplayCheckInput): Promise<void> {
  const cachedCheck = await runTenetJson({ args: ['check'], extraEnv, project });
  const states = readClauseStates(cachedCheck.report);

  assert.equal(cachedCheck.code, EXIT_UNSETTLED, cachedCheck.stderr);
  assert.deepEqual(states, EXPECTED_HOLDING_STATES);
  assert.equal(cachedCheck.report.summary.cached, CACHED_CLAUSES);
  assert.equal(cachedCheck.report.summary.questions, 1);
}

async function assertPlantedBugCheck({ extraEnv, project }: ReplayCheckInput): Promise<void> {
  const planted = CLAMP_SOURCE.replace('Math.min(high, Math.max(low, value))', 'Math.max(low, value)');
  const clampFile = join(project.root, 'src/clamp.mjs');

  await writeFile(clampFile, planted, 'utf-8');

  const brokenCheck = await runTenetJson({ args: ['check'], extraEnv, project });

  assert.equal(brokenCheck.code, EXIT_VIOLATED, brokenCheck.stderr);
  assert.ok(brokenCheck.report.summary.violated >= 1);
  assert.equal(brokenCheck.report.summary.cached, 0);
}

async function checkReplayScanCacheAndPlantedBug(context: TestContext): Promise<void> {
  const project = await createClampProject(context);
  const extraEnv = { TENET_EXAMINER_MODEL: CLAMP_EXAMINER_MODEL, TENET_REPLAY: CLAMP_RECORDING };

  await assertScanResult({ extraEnv, project });
  await assertCachedCheck({ extraEnv, project });
  await assertPlantedBugCheck({ extraEnv, project });
}

function assertBudgetOutcome({ code, report, schema, stderr, value }: AssertBudgetOutcomeInput): void {
  const schemaViolations = validateJsonSchema({ schema, value });

  assert.equal(code, EXIT_FAILED, stderr);
  assert.deepEqual(schemaViolations, []);
  assert.equal(report.failure?.code, 'budget');
  assert.equal(report.contracts.length, 0);
  assert.ok(report.summary.cost_usd >= STUB_BUDGET_USD);
}

async function checkEmptySurveyBudgetExhaustion(context: TestContext): Promise<void> {
  const project = await createClampProject(context);
  const models = [STUB_MODEL, STUB_EXAMINER_MODEL] as const;
  const fake = await startFakeProvider({ models, prices: TEST_PRICES, turns: [STUB_EMPTY_SURVEY_TURN] });
  const schemaText = await readFile(REPORT_SCHEMA_PATH, 'utf-8');
  const schema: unknown = JSON.parse(schemaText);

  context.after(fake.close);

  const extraEnv = {
    OPENROUTER_API_KEY: 'test-key',
    OPENROUTER_BASE_URL: fake.baseUrl,
    TENET_EXAMINER_MODEL: STUB_EXAMINER_MODEL,
    TENET_KEEPER_MODEL: STUB_MODEL,
    TENET_LEAD_MODEL: STUB_MODEL,
  };

  const scanned = await runTenetJson({ args: ['scan', '--budget', '0.01'], extraEnv, project });

  assertBudgetOutcome({ ...scanned, schema });
}

void describe('compiled CLI end-to-end binary tests', () => {
  // Clause clause-state/a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no
  // Clause clause-state/a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its
  // Clause clause-state/a-failing-check-makes-its-clause-violated-unless-its-keeper
  // Clause report/the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is
  void it('replays clamp-scan: scan drafts & examines, check reuses 6 cached verdicts, planted bug exits 1', async (context) => {
    await checkReplayScanCacheAndPlantedBug(context);
  });

  // Clause clause-state/every-clause-has-exactly-one-state-holds-violated-or-unverified
  // Clause report/the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is
  void it('empty-survey budget exhaustion exits 3 with valid tenet.report/1 and budget failure', async (context) => {
    await checkEmptySurveyBudgetExhaustion(context);
  });
});
