/** Golden parity tests asserting byte-for-byte equality with every committed golden file in `test/fixtures/golden/`. */
import { strict as assert } from 'node:assert';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { Effect, Option } from 'effect';
import { renderJson, renderPullRequest, renderQuestion, renderTerminal, splitLines } from 'tenet/report';
import { PLAIN_TERMINAL } from './builders/index.mts';
import { listScreens } from './list-screens.mts';
import { buildReviewQuestion } from './screens/index.mts';

const GOLDEN_DIR = resolve(import.meta.dirname, '../fixtures/golden');
const GOLDEN_READ_CONCURRENCY = 8;

const EXPECTED_SCREEN_NAMES = [
  'home',
  'home-empty',
  'scan',
  'check-holds',
  'check-violated',
  'check-unverified',
  'check-no-model',
  'fix',
  'review-question',
  'require',
  'ask',
  'improve',
  'pull-request',
  'failure-document',
  'failure-worker',
] as const;

const SPEC_TEXTS = [
  {
    file: 'home.txt',
    lines: [
      'my-app   38 contracts   catches 81% of planted bugs   74% settled by script',
      '',
      '  packages/billing/    function   \u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}   all hold',
      '  packages/api/        boundary   \u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2588}\u{2591}\u{2591}\u{2591}   2 violated',
      '  packages/importer/   mixed      \u{2588}\u{2588}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}\u{2591}   split proposed',
      '',
      '  3 questions need you.   Next: tenet review',
      '',
    ],
  },
  {
    file: 'ask.txt',
    lines: [
      'refunds',
      '',
      '  No. A charge of 10.005 would refund 10.01, which breaks',
      '  "A refund never exceeds its charge."',
      '  @macromackie stated that clause on 2026-11-30, so only a person can change it.',
      '',
      '  What would hold: round down, or cap the refund at the charge.',
      '',
    ],
  },
  {
    file: 'review-question.txt',
    lines: [
      '1 of 3   packages/api/src/export.ts   asked by the keeper of api-export',
      '',
      '  export() used to return [] for an empty input. It now throws EmptyInput.',
      '  Nothing in the docs or tests says which is intended.',
      '',
      '  [y] intended: update the clause',
      '  [n] not intended: restore the old behavior',
      '  [s] skip',
      '',
    ],
  },
  {
    file: 'pull-request.md',
    lines: [
      '7 keepers reviewed this change',
      '  \u{2713} 5 hold              4 by script, 1 by reading',
      '  \u{00D7} 1 violated          refunds: "A refund never exceeds its charge"',
      '  ? 1 behavior change   export() now throws on empty input. Intended?',
      '',
      '  Changed clause, needs your approval:',
      '    "0 means use the default"  became  "0 means no timeout"',
      '  New code: 1 contract drafted for packages/api/src/export.ts',
      '',
    ],
  },
] as const;

type RenderedFile = { readonly content: string; readonly file: string };
type ReadGoldenInput = { readonly file: string };

function readGoldenEffect({ file }: ReadGoldenInput): Effect.Effect<string, unknown> {
  const fullPath = resolve(GOLDEN_DIR, file);

  return Effect.tryPromise(async () => await readFile(fullPath, 'utf-8'));
}

function buildAllScreenRenderings(): readonly RenderedFile[] {
  const out: RenderedFile[] = [];

  for (const screen of listScreens()) {
    const json = renderJson({ report: screen.report });

    out.push({ content: json, file: `${screen.name}.json` });

    if (screen.name === 'pull-request') {
      const markdown = renderPullRequest({ report: screen.report, sources: screen.sources });

      out.push({ content: markdown, file: `${screen.name}.md` });
    } else {
      const text = renderTerminal({ report: screen.report, sources: screen.sources, terminal: PLAIN_TERMINAL });

      out.push({ content: text, file: `${screen.name}.txt` });
    }
  }

  return out;
}

function buildReviewCardRenderings(): readonly RenderedFile[] {
  const report = buildReviewQuestion();
  const out: RenderedFile[] = [];

  for (const index of [0, 1, 2]) {
    const card = renderQuestion({ index, report, terminal: PLAIN_TERMINAL });
    const hasCard = Option.isSome(card);

    assert.equal(hasCard, true);

    if (Option.isSome(card)) {
      const cardNumber = String(index + 1);

      out.push({ content: card.value, file: `review-question-${cardNumber}.txt` });
    }
  }

  return out;
}

async function checkAllGoldenFiles(): Promise<void> {
  const renderings = [...buildAllScreenRenderings(), ...buildReviewCardRenderings()];
  const rawFiles = await readdir(GOLDEN_DIR);
  const committed = rawFiles.toSorted();
  const renderedNames = renderings.map((entry) => entry.file).toSorted();

  assert.equal(committed.length, 33);
  assert.deepEqual(renderedNames, committed);

  const readAll = Effect.forEach(renderings, (entry) => readGoldenEffect({ file: entry.file }), { concurrency: GOLDEN_READ_CONCURRENCY });
  const expectedTexts = await Effect.runPromise(readAll);

  for (const [index, entry] of renderings.entries()) {
    assert.equal(entry.content, expectedTexts[index], `${entry.file} differs from committed golden file`);
  }
}

function checkListedScreens(): void {
  const names = listScreens().map((screen) => screen.name);

  assert.deepEqual(names, [...EXPECTED_SCREEN_NAMES]);
}

type AssertCleanRenderingInput = { readonly entry: RenderedFile };

function assertCleanRendering({ entry }: AssertCleanRenderingInput): void {
  const endsWithNewline = entry.content.endsWith('\n');
  const endsWithBlankLine = entry.content.endsWith('\n\n');
  const hasEscape = entry.content.includes('\u{1B}');

  assert.equal(endsWithNewline, true, `${entry.file} lacks final newline`);
  assert.equal(endsWithBlankLine, false, `${entry.file} ends with blank line`);
  assert.equal(hasEscape, false, `${entry.file} holds escape without color`);

  for (const line of splitLines({ text: entry.content })) {
    const trimmed = line.trimEnd();
    const shown = JSON.stringify(line);

    assert.equal(line, trimmed, `${entry.file} has trailing spaces in ${shown}`);
  }
}

function checkNoTrailingSpacesOrEscapes(): void {
  for (const entry of buildAllScreenRenderings()) {
    assertCleanRendering({ entry });
  }
}

function checkSpecTexts(): void {
  const pairs = buildAllScreenRenderings().map((entry): readonly [string, string] => [entry.file, entry.content]);
  const renderings = new Map(pairs);

  for (const spec of SPEC_TEXTS) {
    const text = renderings.get(spec.file) ?? '';
    const snippet = spec.lines.join('\n');
    const hasSnippet = text.includes(snippet);

    assert.equal(hasSnippet, true, `${spec.file} does not hold the spec text`);
  }
}

void describe('golden parity', () => {
  void it('matches all 33 golden files byte-for-byte', async () => {
    await checkAllGoldenFiles();
  });

  void it('builds every listed screen in order', () => {
    checkListedScreens();
  });

  void it('produces no trailing spaces or escape sequences in plain renderings', () => {
    checkNoTrailingSpacesOrEscapes();
  });

  void it('contains every spec snippet line for line', () => {
    checkSpecTexts();
  });
});
