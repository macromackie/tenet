/** Tests of rendered finding cards, unverified clauses, home progress bars, and document problems. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { createSummary, NO_SOURCES, renderTerminal, type DecidedBy, type FindingReport, type Report } from 'tenet/report';
import {
  buildClause,
  buildContract,
  buildFinding,
  buildPiece,
  buildReport,
  buildSources,
  PLAIN_TERMINAL,
} from './builders/index.mts';
import { listScreens } from './list-screens.mts';
import { buildCheckViolated } from './screens/index.mts';

type RenderPlainInput = { readonly report: Report };
type AssertTextInput = { readonly actual: string; readonly needle: string };
type BuildSingleViolatedReportInput = { readonly by: DecidedBy; readonly finding: FindingReport };

function buildSingleViolatedReport({ by, finding }: BuildSingleViolatedReportInput): Report {
  const clause = buildClause({
    by,
    findings: [finding],
    sentence: 'A breaks.',
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    state: 'violated',
  });

  const broken = buildContract({ clauses: [clause], kind: 'function', name: 'a' });

  return { ...buildReport({ command: 'check', contracts: 1 }), contracts: [broken] };
}

function renderPlain({ report }: RenderPlainInput): string {
  return renderTerminal({ report, sources: NO_SOURCES, terminal: PLAIN_TERMINAL });
}

function assertIncludes({ actual, needle }: AssertTextInput): void {
  const found = actual.includes(needle);
  const shown = JSON.stringify(needle);

  assert.equal(found, true, `expected ${shown} in output`);
}

function assertExcludes({ actual, needle }: AssertTextInput): void {
  const found = actual.includes(needle);
  const shown = JSON.stringify(needle);

  assert.equal(found, false, `did not expect ${shown} in output`);
}

function assertStartsWith({ actual, needle }: AssertTextInput): void {
  const matches = actual.startsWith(needle);
  const shown = JSON.stringify(needle);

  assert.equal(matches, true, `expected output to start with ${shown}`);
}

function checkFindingShowsEveryRow(): void {
  const entry = listScreens().find((screen) => screen.name === 'check-violated');

  assert.notEqual(entry, undefined);

  if (entry === undefined) {
    return;
  }

  const text = renderTerminal({ report: entry.report, sources: entry.sources, terminal: PLAIN_TERMINAL });

  const expected = [
    'violated  api-timeouts: An explicit timeout of 0 disables the timeout.',
    '    \u{256D}\u{2500}[packages/api/src/timeouts.ts:41:14]',
    ' 41 \u{2502}   const ms = opts.timeout || DEFAULT_MS',
    '    \u{2502}              \u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}  0 falls through to the default',
    '    \u{2570}\u{2500}',
    '  observed  resolveTimeout({ timeout: 0 }) returned 30000, expected 0',
    '  source    stated by @macromackie on 2026-11-30',
    '  found by  script checks/zero-disables.test.ts',
    '  fix       use ?? in place of ||            tenet fix api-timeouts',
  ].join('\n');

  assertStartsWith({ actual: text, needle: expected });
}

function checkFindingWithoutColumnUnderlinesWholeLine(): void {
  const found = buildFinding({ foundBy: 'reading', label: 'here', line: 2, path: 'a.ts' });
  const report = buildSingleViolatedReport({ by: 'reading', finding: found });
  const sources = buildSources({ files: [{ firstLine: 2, lines: ['    return total;'], path: 'a.ts' }] });
  const text = renderTerminal({ report, sources, terminal: PLAIN_TERMINAL });

  assertIncludes({ actual: text, needle: '  \u{2502}     \u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}  here\n' });
}

function checkUnreadableFileOmitsSnippet(): void {
  const violated = buildCheckViolated();
  const text = renderPlain({ report: violated });

  assertIncludes({ actual: text, needle: '  at        packages/api/src/timeouts.ts:41:14   0 falls through to the default\n' });
  assertExcludes({ actual: text, needle: '\u{256D}' });
  assertIncludes({ actual: text, needle: '  found by  script checks/zero-disables.test.ts\n' });
}

function buildThirtyLines(): string {
  const lines: string[] = [];

  for (let number = 1; number <= 30; number += 1) {
    const lineText = `line ${String(number)}`;

    lines.push(lineText);
  }

  return lines.join('\n');
}

function checkUnexplainedFailureShowsLastTwentyLines(): void {
  const output = buildThirtyLines();

  const found = buildFinding({
    foundBy: 'script check.mjs',
    label: 'the check failed',
    line: 1,
    output,
    path: 'check.mjs',
  });

  const report = buildSingleViolatedReport({ by: 'script', finding: found });
  const text = renderPlain({ report });

  assertIncludes({ actual: text, needle: '  output    line 11\n            line 12\n' });
  assertIncludes({ actual: text, needle: '            line 30\n' });
  assertExcludes({ actual: text, needle: 'line 10\n' });
  assertExcludes({ actual: text, needle: 'observed' });
}

function checkUnverifiedPrintsLineAndReason(): void {
  const violated = buildCheckViolated();
  const text = renderPlain({ report: violated });

  assertIncludes({
    actual: text,
    needle: 'unverified  api-timeouts: Retries stop after three attempts.\n  why       the clause needs reading, and no model key is set\n',
  });
}

function buildHomeBarFixture(): Report {
  const rows = [
    buildPiece({ holds: 3, kind: 'function', path: 'all/', unverified: 0, violated: 0 }),
    buildPiece({ holds: 99, kind: 'boundary', path: 'most/', unverified: 0, violated: 1 }),
    buildPiece({ holds: 1, kind: 'machine', path: 'few/', unverified: 99, violated: 0 }),
    buildPiece({ holds: 0, kind: 'package', path: 'none/', unverified: 2, violated: 0 }),
    buildPiece({
      holds: 1,
      kind: 'mixed',
      path: 'mixed/',
      split: [{ kind: 'function', path: 'mixed/a/' }],
      unverified: 1,
      violated: 0,
    }),
  ];

  return { ...buildReport({ command: 'home', contracts: 5 }), pieces: rows };
}

function checkHomeBarShowsShareThatHolds(): void {
  const home = buildHomeBarFixture();
  const text = renderPlain({ report: home });

  assertIncludes({ actual: text, needle: '  all/     function   \u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}   all hold\n' });
  assertIncludes({ actual: text, needle: '  most/    boundary   \u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2591}   1 violated\n' });
  assertIncludes({ actual: text, needle: '  few/     machine    \u{2588}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}   99 unverified\n' });
  assertIncludes({ actual: text, needle: '  none/    package    \u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}   2 unverified\n' });
  assertIncludes({ actual: text, needle: '  mixed/   mixed      \u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}   split proposed\n' });
  assertStartsWith({ actual: text, needle: 'my-app   5 contracts\n' });
}

function checkHomeOmitsUnknownMetricsAndShowsKnown(): void {
  const home = buildHomeBarFixture();
  const known: Report = { ...home, summary: { ...createSummary(), catch_rate: 0.5 } };
  const knownText = renderPlain({ report: known });

  assertStartsWith({ actual: knownText, needle: 'my-app   5 contracts   catches 50% of planted bugs\n' });
}

function checkDocumentProblemShowsLine(): void {
  const entry = listScreens().find((screen) => screen.name === 'failure-document');

  assert.notEqual(entry, undefined);

  if (entry === undefined) {
    return;
  }

  const text = renderTerminal({ report: entry.report, sources: entry.sources, terminal: PLAIN_TERMINAL });

  const expected = [
    'error  Unknown key `govern` in the frontmatter.',
    '   \u{256D}\u{2500}[packages/api/.contracts/api-timeouts/CONTRACT.md:4:1]',
    ' 4 \u{2502} govern:',
    '   \u{2502} \u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}\u{2500}  did you mean `governs`?',
    '   \u{2570}\u{2500}',
    '',
  ].join('\n');

  assertStartsWith({ actual: text, needle: expected });
}

function checkOrderViolatedThenUnverifiedThenSummary(): void {
  const violated = buildCheckViolated();
  const text = renderPlain({ report: violated });
  const violatedAt = text.indexOf('violated  ');
  const unverifiedAt = text.indexOf('unverified  ');
  const summaryAt = text.indexOf('41 clauses: 38 hold, 1 violated, 2 unverified   83% by script   $0.004   1.2s');
  const nextAt = text.indexOf('Next: tenet fix api-timeouts');

  assert.equal(violatedAt !== -1 && violatedAt < unverifiedAt, true);
  assert.equal(unverifiedAt < summaryAt, true);
  assert.equal(summaryAt < nextAt, true);
  assertExcludes({ actual: text, needle: 'holds  ' });
}

function checkPackUnexaminedSummary(): void {
  const first = buildClause({ by: 'none', reason: 'not_examined', sentence: 'Pack clause one.', source: { type: 'pack' }, state: 'unverified' });
  const second = buildClause({ by: 'none', reason: 'not_examined', sentence: 'Pack clause two.', source: { type: 'pack' }, state: 'unverified' });
  const packContract = buildContract({ clauses: [first, second], kind: 'function', name: 'pack-a' });
  const base = buildReport({ command: 'check', contracts: 1 });
  const text = renderPlain({ report: { ...base, contracts: [packContract] } });

  assertIncludes({
    actual: text,
    needle: 'unverified  2 pack clauses in 1 contract have no exam yet. Their pack ships without one, so they are not checked.\n',
  });
}

void describe('card and bar rendering', () => {
  void it('draws every row of a finding card', () => {
    checkFindingShowsEveryRow();
  });

  void it('underlines the whole line when a finding has no column', () => {
    checkFindingWithoutColumnUnderlinesWholeLine();
  });

  void it('falls back to an at row when the source file cannot be read', () => {
    checkUnreadableFileOmitsSnippet();
  });

  void it('shows the last 20 lines of check output when no keeper explained the failure', () => {
    checkUnexplainedFailureShowsLastTwentyLines();
  });

  void it('prints an unverified clause with its plain-English reason', () => {
    checkUnverifiedPrintsLineAndReason();
  });

  void it('renders rounded 10-cell home bars and omits unknown metrics', () => {
    checkHomeBarShowsShareThatHolds();
    checkHomeOmitsUnknownMetricsAndShowsKnown();
  });

  void it('draws a located document problem with its offending line', () => {
    checkDocumentProblemShowsLine();
  });

  void it('orders violated clauses, then unverified, then summary, then next command', () => {
    checkOrderViolatedThenUnverifiedThenSummary();
  });

  void it('collapses unexamined pack clauses into one summary line', () => {
    checkPackUnexaminedSummary();
  });
});
