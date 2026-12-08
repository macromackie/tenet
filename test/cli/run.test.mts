/** Unit tests for `runCli` streams, exit codes, color, progress, failure handling, and interruption. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Effect } from 'effect';
import type { Terminals } from 'tenet/cli';
import {
  EXIT_CANCELLED,
  EXIT_FAILED,
  EXIT_HOLDS,
  EXIT_UNSETTLED,
  EXIT_VIOLATED,
  NO_SOURCES,
  renderJson,
  renderTerminal,
  type Report,
  type State,
  type Terminal,
} from 'tenet/report';
import {
  assertTextMatch,
  buildClauseReport,
  buildFailedReport,
  buildQuestionsReport,
  createDouble,
  type DoubleHandle,
  executeTestRun,
} from './support/index.mts';

const PLAIN_TERMINAL = {
  isColorAllowed: true,
  isTerminal: false,
  isUtf8: true,
  width: 100,
} as const satisfies Terminal;

const TTY_TERMINAL = {
  isColorAllowed: true,
  isTerminal: true,
  isUtf8: true,
  width: 100,
} as const satisfies Terminal;

const STDERR_ONLY_TERMINALS = {
  isStderrTerminal: true,
  isStdinTerminal: false,
  isStdoutTerminal: false,
  width: 100,
} as const satisfies Terminals;

const STATE_EXIT_CASES: readonly (readonly [State, number])[] = [
  ['holds', EXIT_HOLDS],
  ['violated', EXIT_VIOLATED],
  ['unverified', EXIT_UNSETTLED],
];

type ScriptedInput = Readonly<{
  name: string;
  progress?: readonly string[];
  report: Report;
}>;

function buildScriptedDouble({ name, progress, report }: ScriptedInput): DoubleHandle {
  const reports = new Map<string, Report>([[name, report]]);

  if (progress !== undefined) {
    return createDouble({ progress, reports });
  }

  return createDouble({ reports });
}

async function checkStdoutAndStderrSeparation(): Promise<void> {
  const violated = buildClauseReport({ command: 'check', state: 'violated' });
  const double = buildScriptedDouble({ name: 'check', progress: ['checking refunds'], report: violated });
  const ran = await executeTestRun({ args: ['check'], double, isAllTerminals: true });
  const expected = renderTerminal({ report: violated, sources: NO_SOURCES, terminal: TTY_TERMINAL });

  assert.equal(ran.out, expected);
  assertTextMatch({ expected: true, haystack: ran.error, needle: 'checking refunds' });
  assertTextMatch({ expected: false, haystack: ran.error, needle: 'refund never exceeds' });
}

async function checkProgressOnlyOnTerminal(): Promise<void> {
  const double = createDouble({ progress: ['checking refunds'] });
  const plain = await executeTestRun({ args: ['check'], double });
  const dumb = await executeTestRun({ args: ['check'], double, env: { TERM: 'dumb' }, isAllTerminals: true });

  assert.equal(plain.error, '');
  assert.equal(dumb.error, '');
}

async function checkJsonDocumentOnStdout(): Promise<void> {
  const violated = buildClauseReport({ command: 'check', state: 'violated' });
  const double = buildScriptedDouble({ name: 'check', report: violated });
  const ran = await executeTestRun({ args: ['check', '--json'], double });
  const expected = renderJson({ report: violated });
  const endsWithBrace = ran.out.endsWith('}\n');

  assert.equal(ran.out, expected);
  assert.equal(endsWithBrace, true);
  assert.equal(ran.error, '');
  assert.equal(ran.code, EXIT_VIOLATED);
}

async function checkPlainFailure(): Promise<void> {
  const failed = buildFailedReport({ code: 'sandbox_unavailable', command: 'check' });
  const double = buildScriptedDouble({ name: 'check', report: failed });
  const plain = await executeTestRun({ args: ['check'], double });
  const expectedError = renderTerminal({ report: failed, sources: NO_SOURCES, terminal: PLAIN_TERMINAL });

  assert.equal(plain.code, EXIT_FAILED);
  assert.equal(plain.out, '');
  assert.equal(plain.error, expectedError);
}

async function checkJsonFailure(): Promise<void> {
  const failed = buildFailedReport({ code: 'sandbox_unavailable', command: 'check' });
  const double = buildScriptedDouble({ name: 'check', report: failed });
  const json = await executeTestRun({ args: ['check', '--json'], double });
  const expectedJson = renderJson({ report: failed });

  assert.equal(json.code, EXIT_FAILED);
  assert.equal(json.out, expectedJson);
  assertTextMatch({ expected: true, haystack: json.error, needle: 'It failed with sandbox_unavailable.' });
}

async function checkUnreadableWorkingDirectory(): Promise<void> {
  const double = createDouble({});
  const ran = await executeTestRun({ args: ['check'], cwdError: 'No such file or directory', double });

  assert.equal(ran.code, EXIT_FAILED);
  assertTextMatch({ expected: true, haystack: ran.error, needle: 'working directory' });
  assert.equal(ran.out, '');
}

async function checkOneStateExitCode([state, expectedCode]: readonly [State, number]): Promise<void> {
  const report = buildClauseReport({ command: 'check', state });
  const double = buildScriptedDouble({ name: 'check', report });
  const ran = await executeTestRun({ args: ['check'], double });

  assert.equal(ran.code, expectedCode);
}

type AssertExitCodeInput = Readonly<{
  args: readonly string[];
  expectedCode: number;
  name: string;
  report: Report;
}>;

async function checkScriptedExitCode({ args, expectedCode, name, report }: AssertExitCodeInput): Promise<void> {
  const double = buildScriptedDouble({ name, report });
  const ran = await executeTestRun({ args, double });

  assert.equal(ran.code, expectedCode);
}

async function checkCommandSpecificExitCodes(): Promise<void> {
  const questionsReport = buildQuestionsReport({ ids: ['q-00000001'] });
  const homeReport = buildClauseReport({ command: 'home', state: 'violated' });
  const askReport = buildClauseReport({ command: 'ask', state: 'violated' });

  await checkScriptedExitCode({ args: ['review'], expectedCode: EXIT_UNSETTLED, name: 'questions', report: questionsReport });
  await checkScriptedExitCode({ args: [], expectedCode: EXIT_HOLDS, name: 'home', report: homeReport });
  await checkScriptedExitCode({ args: ['ask', 'refunds'], expectedCode: EXIT_HOLDS, name: 'ask', report: askReport });
}

async function checkExitCodeMapping(): Promise<void> {
  const runCases = Effect.forEach(
    STATE_EXIT_CASES,
    (pair) => Effect.promise(async () => await checkOneStateExitCode(pair)),
    { concurrency: 1 },
  );

  await Effect.runPromise(runCases);
  await checkCommandSpecificExitCodes();
}

async function checkColorRules(): Promise<void> {
  const report = buildClauseReport({ command: 'check', state: 'violated' });
  const double = buildScriptedDouble({ name: 'check', report });
  const colored = await executeTestRun({ args: ['check'], double, isAllTerminals: true });
  const piped = await executeTestRun({ args: ['check'], double });
  const noColor = await executeTestRun({ args: ['check'], double, env: { NO_COLOR: '1' }, isAllTerminals: true });
  const redirected = await executeTestRun({ args: ['check'], double, terminals: STDERR_ONLY_TERMINALS });

  assertTextMatch({ expected: true, haystack: colored.out, needle: '\u{001B}' });
  assertTextMatch({ expected: false, haystack: piped.out, needle: '\u{001B}' });
  assertTextMatch({ expected: false, haystack: noColor.out, needle: '\u{001B}' });
  assertTextMatch({ expected: false, haystack: redirected.out, needle: '\u{001B}' });
}

function createAbortedSignal(): AbortSignal {
  const controller = new AbortController();

  controller.abort();

  return controller.signal;
}

async function checkInterruptCancelsAndExits130(): Promise<void> {
  const partial = buildClauseReport({ command: 'check', state: 'holds' });
  const reports = new Map<string, Report>([['check', partial]]);
  const double = createDouble({ reports, shouldWaitForCancel: true });
  const signal = createAbortedSignal();
  const ran = await executeTestRun({ args: ['check'], double, signal });
  const expected = renderTerminal({ report: partial, sources: NO_SOURCES, terminal: PLAIN_TERMINAL });
  const { isCancelled } = double.readLog();

  assert.equal(ran.code, EXIT_CANCELLED);
  assert.equal(isCancelled, true);
  assert.equal(ran.out, expected);
}

void describe('cli runner streams, exit codes, and cancellation', () => {
  void it('sends only the report to stdout and progress to stderr', async () => {
    await checkStdoutAndStderrSeparation();
  });

  void it('draws live progress only on a non-dumb terminal', async () => {
    await checkProgressOnlyOnTerminal();
  });

  void it('prints exactly one JSON document with --json', async () => {
    await checkJsonDocumentOnStdout();
  });

  void it('sends failures to stderr and exits 3, emitting JSON when --json is set', async () => {
    await checkPlainFailure();
    await checkJsonFailure();
  });

  void it('reports an unreadable working directory as exit 3', async () => {
    await checkUnreadableWorkingDirectory();
  });

  void it('maps report outcomes to exit codes 0, 1, and 2', async () => {
    await checkExitCodeMapping();
  });

  void it('uses color only when stdout is a terminal and NO_COLOR is unset', async () => {
    await checkColorRules();
  });

  void it('cancels an interrupted operation, keeps its report, and exits 130', async () => {
    await checkInterruptCancelsAndExits130();
  });
});
