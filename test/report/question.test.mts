/** Tests for rendering individual `tenet review` question cards and ordering. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { Effect, Option } from 'effect';
import { NO_SOURCES, renderQuestion, renderTerminal } from 'tenet/report';
import { PLAIN_TERMINAL } from './builders/index.mts';
import { buildReviewQuestion } from './screens/index.mts';

const GOLDEN_DIR = resolve(import.meta.dirname, '../fixtures/golden');
const CARD_INDICES = [0, 1, 2] as const;
const CARD_READ_CONCURRENCY = 3;

type ReadCardInput = { readonly index: number };

function readGoldenCard({ index }: ReadCardInput): Effect.Effect<string, unknown> {
  const cardNumber = String(index + 1);
  const expectedPath = resolve(GOLDEN_DIR, `review-question-${cardNumber}.txt`);

  return Effect.tryPromise(async () => await readFile(expectedPath, 'utf-8'));
}

async function checkEachQuestionCardMatchesGolden(): Promise<void> {
  const report = buildReviewQuestion();
  const readAll = Effect.forEach(CARD_INDICES, (index) => readGoldenCard({ index }), { concurrency: CARD_READ_CONCURRENCY });
  const expectedCards = await Effect.runPromise(readAll);

  for (const index of CARD_INDICES) {
    const card = renderQuestion({ index, report, terminal: PLAIN_TERMINAL });
    const actual = Option.getOrElse(card, () => '');

    assert.equal(actual, expectedCards[index]);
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

function checkReviewScreenStartsWithCardsInOrder(): void {
  const report = buildReviewQuestion();
  const cards: string[] = [];

  for (const index of CARD_INDICES) {
    const card = renderQuestion({ index, report, terminal: PLAIN_TERMINAL });
    const value = Option.getOrElse(card, () => '');

    cards.push(value);
  }

  const screen = renderTerminal({ report, sources: NO_SOURCES, terminal: PLAIN_TERMINAL });
  const joinedCards = cards.join('\n');
  const startsWithCards = screen.startsWith(joinedCards);

  assert.equal(startsWithCards, true);
}

void describe('review question cards', () => {
  void it('matches review-question-{1,2,3}.txt byte-for-byte', async () => {
    await checkEachQuestionCardMatchesGolden();
  });

  void it('returns Option.none() past the last question', () => {
    checkOutOfRangeQuestionIsNone();
  });

  void it('places the question cards in order at the top of the review screen', () => {
    checkReviewScreenStartsWithCardsInOrder();
  });
});
