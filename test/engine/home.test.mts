/** Tests for `tenet` (home screen): empty project, map rows, rates, open questions, and next steps. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { deriveClauseId } from 'tenet/contracts';
import { exitCode } from 'tenet/report';
import { makeProject } from '../sandbox/index.mts';
import {
  buildContractFiles,
  buildQuestionsJson,
  createFakeRunner,
  openTestEngine,
  readProjectFile,
  runTestCheck,
} from './support/index.mts';

const AUTH_SENTENCE = 'Auth checks every token before issuing a session.';
const AUTH_CLAUSE = deriveClauseId({ sentence: AUTH_SENTENCE });
const BILLING_SENTENCE = 'Billing never rounds an invoice amount below zero.';
const BILLING_CLAUSE = deriveClauseId({ sentence: BILLING_SENTENCE });

async function checkEmptyProjectHome(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = true;\n' } });
  const fake = createFakeRunner();
  const engine = await openTestEngine({ runner: fake.runner, start: root });
  const report = await engine.runHome();
  const verdictsFile = await readProjectFile({ path: '.tenet/verdicts.jsonl', root });
  const code = exitCode({ report });
  const missingVerdicts = Option.isNone(verdictsFile);

  assert.deepEqual(
    [report.command, code, fake.calls.length, report.pieces.length, report.next[0]?.command, missingVerdicts],
    ['home', 0, 0, 0, 'tenet scan', true],
  );
}

async function createPopulatedHomeProject(context: TestContext): Promise<string> {
  const authFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/auth.sh', exam: { settledBy: 'script', wrongCaught: 3, wrongTotal: 4 }, sentence: AUTH_SENTENCE }],
    governs: 'auth/**',
    kind: 'boundary',
    name: 'auth',
  });

  const billingFiles = buildContractFiles({
    clauses: [{ sentence: BILLING_SENTENCE }],
    governs: 'billing/**',
    kind: 'machine',
    name: 'billing',
  });

  const questionsJson = buildQuestionsJson({
    questions: [
      {
        asked_by: 'lead',
        clause: BILLING_CLAUSE,
        id: 'q-bill',
        kind: 'new_clause',
        options: [{ effect: { do: 'note', text: 'Keep clause' }, key: 'a', label: 'Keep clause' }],
        text: 'Confirm invoice floor.',
      },
    ],
  });

  return await makeProject({
    context,
    files: {
      ...authFiles,
      ...billingFiles,
      '.contracts/billing/assets/questions.json': questionsJson,
      'auth/login.ts': 'export const login = () => true;\n',
      'billing/invoice.ts': 'export const total = (n: number) => n;\n',
    },
  });
}

async function checkPopulatedHomeMetricsAndNextSteps(context: TestContext): Promise<void> {
  const root = await createPopulatedHomeProject(context);

  await runTestCheck({
    events: [
      {
        by: 'script',
        clause: AUTH_CLAUSE,
        contract: 'auth',
        cost_usd: 0,
        event: 'clause',
        findings: [{ label: 'missing token check', line: 1, path: 'auth/login.ts' }],
        state: 'violated',
      },
      { cost_usd: 0, event: 'done', ok: true, requests: 0 },
    ],
    includeAll: true,
    root,
  });

  const homeFake = createFakeRunner();
  const homeEngine = await openTestEngine({ runner: homeFake.runner, start: root });
  const report = await homeEngine.runHome();
  const nextCommands = report.next.map((step) => step.command);

  assert.deepEqual(
    [
      homeFake.calls.length,
      report.project.contracts,
      report.pieces.length,
      report.pieces[0]?.path,
      report.pieces[0]?.violated,
      report.pieces[1]?.path,
      report.summary.catch_rate,
      report.summary.script_share,
      report.summary.questions,
      nextCommands,
    ],
    [0, 2, 2, 'auth/', 1, 'billing/', 0.75, 0.5, 1, ['tenet fix auth', 'tenet scan', 'tenet review']],
  );
}

void describe('engine home', () => {
  void it('suggests tenet scan on an empty project and starts no job', async (context) => await checkEmptyProjectHome(context));
  void it('reports map rows, catch rate, script share, open questions, and prioritized next steps', async (context) =>
    await checkPopulatedHomeMetricsAndNextSteps(context));
});
