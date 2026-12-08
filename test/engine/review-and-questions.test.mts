/** Tests for `tenet review`, answering questions, re-examination, and auto-closing settled questions. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { deriveClauseId } from 'tenet/contracts';
import {
  buildContractFiles,
  buildQuestionsJson,
  buildTestEnvironment,
  createFakeRunner,
  createProgressRecorder,
  exitCode,
  makeProject,
  openTestEngine,
  readProjectFile,
  runTestCheck,
} from './support/index.mts';

const CLAUSE_TEXT = 'Rejects negative payment amounts.';
const CLAUSE_ID = deriveClauseId({ sentence: CLAUSE_TEXT });

function buildAutoCloseQuestionsJson(): string {
  return buildQuestionsJson({
    questions: [
      {
        asked_by: 'keeper',
        clause: CLAUSE_ID,
        id: 'q-behavior',
        kind: 'behavior_change',
        options: [{ effect: { do: 'fix' }, key: 'a', label: 'Fix' }],
        text: 'Observed behavior changed earlier.',
      },
      {
        asked_by: 'examiner',
        clause: CLAUSE_ID,
        id: 'q-disagree',
        kind: 'disagreement',
        options: [{ effect: { do: 'fix' }, key: 'a', label: 'Fix' }],
        text: 'Examiner disagreed earlier.',
      },
      {
        asked_by: 'lead',
        clause: CLAUSE_ID,
        id: 'q-ambig',
        kind: 'new_clause',
        options: [{ effect: { do: 'note', text: 'Keep' }, key: 'a', label: 'Keep' }],
        text: 'General ambiguity stays open.',
      },
    ],
  });
}

async function createQuestionFixture(context: TestContext): Promise<string> {
  const payFiles = buildContractFiles({ clauses: [{ sentence: CLAUSE_TEXT }], governs: 'src/**', name: 'pay' });

  const questionsJson = buildQuestionsJson({
    questions: [
      {
        asked_by: 'lead',
        clause: CLAUSE_ID,
        id: 'q-zero',
        kind: 'new_clause',
        options: [
          { effect: { do: 'state', sentence: 'Rejects payment amounts of zero or less.' }, key: 'a', label: 'Reject zero too' },
          { effect: { do: 'note', text: 'Keep as written' }, key: 'b', label: 'Keep as written' },
        ],
        text: 'Should zero also be rejected?',
      },
    ],
  });

  return await makeProject({
    context,
    files: { ...payFiles, '.contracts/pay/assets/questions.json': questionsJson, 'src/pay.ts': 'export const pay = (n: number) => n > 0;\n' },
  });
}

type ReadAnswerFilesInput = Readonly<{ root: string }>;

async function readAnswerFiles({ root }: ReadAnswerFilesInput): Promise<readonly [boolean, boolean, boolean]> {
  const updatedDoc = await readProjectFile({ path: '.contracts/pay/CONTRACT.md', root });
  const notes = await readProjectFile({ path: '.contracts/pay/assets/notes.md', root });
  const remaining = await readProjectFile({ path: '.contracts/pay/assets/questions.json', root });
  const hasReword = Option.isSome(updatedDoc) && updatedDoc.value.includes('Rejects payment amounts of zero or less.');

  return [hasReword, Option.isSome(notes), Option.isNone(remaining)];
}

async function checkListQuestionsAndAnswerWithReexamination(context: TestContext): Promise<void> {
  const root = await createQuestionFixture(context);
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const examineFake = createFakeRunner({ events: [{ cost_usd: 0.02, event: 'done', ok: true, requests: 1 }] });
  const engine = await openTestEngine({ runner: examineFake.runner, start: root });
  const listed = await engine.listQuestions();
  const answered = await engine.answer({ key: 'a', question: 'q-zero', signal: controller.signal, sink: progress.sink });
  const [hasReword, hasNotes, removedQuestions] = await readAnswerFiles({ root });
  const answeredExit = exitCode({ report: answered });

  assert.deepEqual(
    [
      listed.questions.length,
      listed.next[0]?.command,
      answeredExit,
      examineFake.calls.length,
      examineFake.calls[0]?.request.job,
      answered.contracts[0]?.clauses[0]?.reason,
      hasReword,
      hasNotes,
      removedQuestions,
      answered.questions.length,
    ],
    [1, 'tenet review q-zero a', 2, 1, 'examine', 'not_examined', true, true, true, 0],
  );
}

async function runUnsignedAnswer({ root }: ReadAnswerFilesInput): Promise<Option.Option<string>> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const environment = buildTestEnvironment({ withoutPerson: true });
  const engine = await openTestEngine({ environment, start: root });
  const report = await engine.answer({ key: 'a', question: 'q-zero', signal: controller.signal, sink: progress.sink });

  return Option.fromUndefinedOr(report.failure?.code);
}

async function runNoKeyAnswers({ root }: ReadAnswerFilesInput): Promise<readonly [Option.Option<string>, number, boolean]> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const fake = createFakeRunner();
  const noKeyEnv = buildTestEnvironment({ hasModelKey: false });
  const noKeyEngine = await openTestEngine({ environment: noKeyEnv, runner: fake.runner, start: root });
  const unknownReport = await noKeyEngine.answer({ key: 'a', question: 'q-missing', signal: controller.signal, sink: progress.sink });
  const noKeyReport = await noKeyEngine.answer({ key: 'a', question: 'q-zero', signal: controller.signal, sink: progress.sink });
  const suggestsScan = noKeyReport.next.some((step) => step.command === 'tenet scan');

  return [Option.fromUndefinedOr(unknownReport.failure?.code), fake.calls.length, suggestsScan];
}

async function checkAnswerWithoutModelKeyAndErrorGuards(context: TestContext): Promise<void> {
  const root = await createQuestionFixture(context);
  const unsignedCodeOption = await runUnsignedAnswer({ root });
  const unsignedCode = Option.getOrElse(unsignedCodeOption, () => '');
  const [unknownOption, callsCount, suggestsScan] = await runNoKeyAnswers({ root });
  const unknownCode = Option.getOrElse(unknownOption, () => '');

  assert.deepEqual([unsignedCode, unknownCode, callsCount, suggestsScan], ['no_git_name', 'unknown_question', 0, true]);
}

async function checkHoldingClauseAutoClosesFailureQuestionsOnly(context: TestContext): Promise<void> {
  const payFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/p.sh', exam: { settledBy: 'script' }, sentence: CLAUSE_TEXT }],
    governs: 'src/**',
    name: 'pay',
  });

  const questionsJson = buildAutoCloseQuestionsJson();

  const root = await makeProject({
    context,
    files: { ...payFiles, '.contracts/pay/assets/questions.json': questionsJson, 'src/pay.ts': 'export const pay = (n: number) => n > 0;\n' },
  });

  const { report } = await runTestCheck({
    events: [
      { by: 'script', clause: CLAUSE_ID, contract: 'pay', cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
      { cost_usd: 0, event: 'done', ok: true, requests: 0 },
    ],
    includeAll: true,
    root,
  });

  const remainingIds = report.questions.map((question) => question.id);
  const code = exitCode({ report });

  assert.deepEqual([remainingIds, code], [['q-ambig'], 2]);
}

void describe('engine review and questions', () => {
  void it('lists open questions and answers with re-examination when a model key is present', async (context) =>
    await checkListQuestionsAndAnswerWithReexamination(context));
  void it('guards unsigned answers, unknown questions, and skips re-examination without a model key', async (context) =>
    await checkAnswerWithoutModelKeyAndErrorGuards(context));
  void it('auto-closes failure-only questions when their clause holds again while keeping non-failure questions open', async (context) =>
    await checkHoldingClauseAutoClosesFailureQuestionsOnly(context));
});
