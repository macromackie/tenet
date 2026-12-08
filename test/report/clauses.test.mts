/** Contract clause tests for unified rendering, canonical JSON, and exit code precedence. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  EXIT_FAILED,
  EXIT_HOLDS,
  EXIT_UNSETTLED,
  EXIT_VIOLATED,
  exitCode,
  NO_SOURCES,
  renderJson,
  renderPullRequest,
  renderTerminal,
  type ContractReport,
  type Report,
} from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildFinding, buildQuestion, buildReport, PLAIN_TERMINAL } from './builders/index.mts';
import { listScreens, type GoldenScreen } from './list-screens.mts';
import { buildCheckViolated, buildWorkerFailure } from './screens/index.mts';

const SNAKE_KEY_PATTERN = /^[a-z_]+$/v;

type ExitFixtures = {
  readonly broken: ContractReport;
  readonly holds: ContractReport;
  readonly open: ContractReport;
};

type AssertSnakeKeysInput = { readonly value: unknown };
type PickFailureInput = { readonly report: Report };
type AssertViolatedScreenInput = { readonly entry: GoldenScreen };
type AssertExitInput = { readonly expected: number; readonly report: Report };

function assertExit({ expected, report }: AssertExitInput): void {
  const actual = exitCode({ report });

  assert.equal(actual, expected);
}

function assertSnakeKeys({ value }: AssertSnakeKeysInput): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSnakeKeys({ value: item });
    }

    return;
  }

  if (typeof value !== 'object' || value === null) {
    return;
  }

  for (const [key, item] of Object.entries(value)) {
    const isSnake = SNAKE_KEY_PATTERN.test(key);

    assert.equal(isSnake, true, `${key} is not snake case`);
    assertSnakeKeys({ value: item });
  }
}

function pickFailure({ report }: PickFailureInput): Pick<Report, 'failure'> {
  if (report.failure !== undefined) {
    return { failure: report.failure };
  }

  return {};
}

function buildExitFixtures(): ExitFixtures {
  const source = { by: '@macromackie', on: '2026-11-30', type: 'stated' } as const;
  const holdsClause = buildClause({ by: 'script', sentence: 'A holds.', source, state: 'holds' });
  const holds = buildContract({ clauses: [holdsClause], kind: 'function', name: 'a' });
  const openClause = buildClause({ by: 'none', reason: 'budget', sentence: 'B is open.', source, state: 'unverified' });
  const open = buildContract({ clauses: [openClause], kind: 'function', name: 'b' });
  const finding = buildFinding({ foundBy: 'reading', label: 'here', line: 1, path: 'c.ts' });
  const brokenClause = buildClause({ by: 'script', findings: [finding], sentence: 'C breaks.', source, state: 'violated' });
  const broken = buildContract({ clauses: [brokenClause], kind: 'function', name: 'c' });

  return { broken, holds, open };
}

function assertViolatedScreenRenderings({ entry }: AssertViolatedScreenInput): void {
  const terminal = renderTerminal({ report: entry.report, sources: entry.sources, terminal: PLAIN_TERMINAL });
  const repeated = renderTerminal({ report: entry.report, sources: entry.sources, terminal: PLAIN_TERMINAL });
  const firstCard = terminal.split('\n\n')[0] ?? '';
  const pullRequest = renderPullRequest({ report: entry.report, sources: entry.sources });
  const withoutSources = renderTerminal({ report: entry.report, sources: NO_SOURCES, terminal: PLAIN_TERMINAL });

  const hasCardAndSnippet = pullRequest.includes(firstCard) && terminal.includes(' 41 \u{2502}   const ms = opts.timeout || DEFAULT_MS');
  const hasSnippetWithoutSources = withoutSources.includes(' 41 \u{2502}');

  assert.equal(terminal, repeated);
  assert.equal(hasCardAndSnippet, true);
  assert.equal(hasSnippetWithoutSources, false);
}

function checkRenderingsComeFromValueAlone(): void {
  const entry = listScreens().find((screen) => screen.name === 'check-violated');

  assert.notEqual(entry, undefined);

  if (entry !== undefined) {
    assertViolatedScreenRenderings({ entry });
  }
}

function checkViolatedJsonFields(): void {
  const violated = buildCheckViolated();
  const violatedJson = renderJson({ report: violated });
  const hasSchema = violatedJson.includes('"schema": "tenet.report/1"');
  const omitsOptionals = !violatedJson.includes('"answer"') && !violatedJson.includes('"catch_rate"');

  assert.equal(hasSchema, true);
  assert.equal(omitsOptionals, true);
}

function checkJsonSingleDocumentAndSnakeKeys(): void {
  for (const screen of listScreens()) {
    const text = renderJson({ report: screen.report });
    const endsCleanly = text.endsWith('}\n') && !text.endsWith('\n\n');

    assert.equal(endsCleanly, true, screen.name);

    const parsed: unknown = JSON.parse(text);

    assertSnakeKeys({ value: parsed });
  }

  checkViolatedJsonFields();
}

function checkExitCodeStatePrecedence(): void {
  const { broken, holds, open } = buildExitFixtures();
  const base = buildReport({ command: 'check', contracts: 3 });

  assertExit({ expected: EXIT_HOLDS, report: { ...base, contracts: [holds] } });
  assertExit({ expected: EXIT_UNSETTLED, report: { ...base, contracts: [holds, open] } });
  assertExit({ expected: EXIT_VIOLATED, report: { ...base, contracts: [open, broken] } });
}

function checkExitCodeQuestionsFailureAndCounts(): void {
  const { broken, holds } = buildExitFixtures();
  const base = buildReport({ command: 'check', contracts: 3 });
  const question = buildQuestion({ contract: 'a', id: 'q-1', text: 'Is it?' });
  const failureReport = buildWorkerFailure();
  const workerFailure = pickFailure({ report: failureReport });
  const scanBase = buildReport({ command: 'scan', contracts: 1 });
  const scanSummary = buildCounts({ holds: 1, unverified: 0, violated: 1 });

  assertExit({ expected: EXIT_UNSETTLED, report: { ...base, contracts: [holds], questions: [question] } });
  assertExit({ expected: EXIT_FAILED, report: { ...base, contracts: [broken], ...workerFailure } });
  assertExit({ expected: EXIT_VIOLATED, report: { ...scanBase, summary: scanSummary } });
}

function checkHomeAndAskExitZeroUnlessFailed(): void {
  const { broken, open } = buildExitFixtures();
  const home: Report = { ...buildReport({ command: 'home', contracts: 2 }), contracts: [broken, open] };
  const ask: Report = { ...buildReport({ command: 'ask', contracts: 1 }), contracts: [broken] };
  const failureReport = buildWorkerFailure();
  const workerFailure = pickFailure({ report: failureReport });
  const failedAsk: Report = { ...ask, ...workerFailure };

  assertExit({ expected: EXIT_HOLDS, report: home });
  assertExit({ expected: EXIT_HOLDS, report: ask });
  assertExit({ expected: EXIT_FAILED, report: failedAsk });
}

void describe('report clauses and exit codes', () => {
  void it('renders terminal and pull request from the report value and sources alone', () => {
    checkRenderingsComeFromValueAlone();
  });

  void it('emits one canonical JSON document with snake_case keys and trailing newline', () => {
    checkJsonSingleDocumentAndSnakeKeys();
  });

  void it('calculates exit codes with precedence 3 > 1 > 2 > 0', () => {
    checkExitCodeStatePrecedence();
    checkExitCodeQuestionsFailureAndCounts();
  });

  void it('exits 0 for home and ask unless Tenet itself failed', () => {
    checkHomeAndAskExitZeroUnlessFailed();
  });
});
