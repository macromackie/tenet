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

function checkOutOfRangeQuestionIsNone(): void {
  const report = buildReviewQuestion();
  const pastLast = renderQuestion({ index: 3, report, terminal: PLAIN_TERMINAL });
  const farOut = renderQuestion({ index: Number.MAX_SAFE_INTEGER, report, terminal: PLAIN_TERMINAL });
  const isPastLastNone = Option.isNone(pastLast);
  const isFarOutNone = Option.isNone(farOut);

  assert.equal(isPastLastNone, true);
  assert.equal(isFarOutNone, true);
}

void describe('golden parity', () => {
  void it('matches all 33 golden files byte-for-byte', async () => {
    await checkAllGoldenFiles();
  });

  void it('produces no trailing spaces or escape sequences in plain renderings', () => {
    checkNoTrailingSpacesOrEscapes();
  });

  void it('returns Option.none() past the last review question', () => {
    checkOutOfRangeQuestionIsNone();
  });
});
