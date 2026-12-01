/** The clause id slug against the shared vectors. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { Result, Schema } from 'effect';
import { deriveClauseId } from '../../protocol/index.mts';

const VECTORS = new URL('../../../protocol/fixtures/slug-vectors.json', import.meta.url);
const Vector = Schema.Struct({ id: Schema.String, sentence: Schema.String });
const Vectors = Schema.Array(Vector);
const decodeVectors = Schema.decodeUnknownResult(Vectors, { onExcessProperty: 'error' });

async function checkClauseIdOfEverySlug(): Promise<void> {
  const text = await readFile(VECTORS, 'utf-8');
  const value: unknown = JSON.parse(text);
  const decoded = decodeVectors(value);
  const vectors = Result.getOrThrow(decoded);

  assert.ok(vectors.length > 0);

  for (const { id, sentence } of vectors) {
    const derived = deriveClauseId({ sentence });

    assert.equal(derived, id, sentence);
  }
}

function checkDashJustPast64Characters(): void {
  const words = 'a'.repeat(64);
  const derived = deriveClauseId({ sentence: `${words} b` });

  assert.equal(derived, words);
}

void describe('clause id', () => {
  // Clause worker-protocol/the-worker-never-parses-contract-md-receipt-json-or-tenet-toml
  // Clause contract-format: the clause id rule, tested against `slug-vectors.json`.
  void it('the clause id of every slug vector matches', async () => await checkClauseIdOfEverySlug());
  void it('a dash just past 64 characters still marks the cut', () => checkDashJustPast64Characters());
});
