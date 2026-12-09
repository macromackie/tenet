import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { rankPieces } from 'tenet/lead';
import { buildFakeAgent, buildSubmitted } from '../find/index.mts';
import { buildPiece } from './build-piece.mts';

const SCRIPTED_A = buildPiece({ path: 'src/a.ts', settled: 'script', size: 10 });
const SCRIPTED_B = buildPiece({ path: 'src/b.ts', settled: 'script', size: 50 });
const SCRIPTED_C = buildPiece({ path: 'src/c.ts', settled: 'script', size: 50 });
const READING = buildPiece({ path: 'src/r.ts', settled: 'reading', size: 500 });
const NO_RECEIPT = buildPiece({ path: 'src/u.ts', settled: 'no_receipt', size: 5 });
const UNSETTLED = buildPiece({ path: 'src/n.ts', settled: 'none', size: 9 });
const UNGOVERNED = buildPiece({ path: 'src/x.ts', settled: 'no_contract', size: 1 });
const GOVERNED_PIECES = [SCRIPTED_A, SCRIPTED_B, READING, NO_RECEIPT, UNSETTLED];
const FAILED = { costUsd: 0.02, failed: { kind: 'provider', message: 'down' } } as const;

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (the tiers come first, then the job's order). */
async function checkRankOrder(): Promise<void> {
  const submitted = buildSubmitted({ submitted: { order: ['src/a.ts', 'src/gone.ts', 'src/a.ts'] } });
  const agent = buildFakeAgent({ outcomes: [submitted] });
  const ranked = await rankPieces({ model: 'lead/model', pieces: GOVERNED_PIECES, runAgent: agent.runAgent });
  const paths = ranked.pieces.map((piece) => piece.path);
  const [job] = agent.inputs;

  assert.deepEqual(paths, ['src/n.ts', 'src/u.ts', 'src/r.ts', 'src/a.ts', 'src/b.ts']);
  assert.deepEqual([ranked.costUsd, agent.inputs.length, job?.role, job?.tools, job?.job], [0.01, 1, 'lead', [], 'rank-pieces']);
  assert.match(job?.message ?? '', /src\/a\.ts \(10 bytes, contract src-a\.ts\)\n {2}- A refund never exceeds its charge\./v);
  assert.doesNotMatch(job?.message ?? '', /src\/r\.ts/v);
}

/** Skips wasting an LLM call ranking script-settled pieces when ungoverned production pieces already exist. */
async function checkSkipsRestRankingWhenUngovernedExists(): Promise<void> {
  const agent = buildFakeAgent({ outcomes: [] });
  const ranked = await rankPieces({ model: 'lead/model', pieces: [SCRIPTED_A, SCRIPTED_B, UNGOVERNED], runAgent: agent.runAgent });
  const paths = ranked.pieces.map((piece) => piece.path);

  assert.deepEqual(paths, ['src/x.ts', 'src/b.ts', 'src/a.ts']);
  assert.equal(agent.inputs.length, 0);
}

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (a failed job falls back to larger first, by path on a tie). */
async function checkFallback(): Promise<void> {
  const agent = buildFakeAgent({ outcomes: [FAILED, FAILED] });
  const pieces = [SCRIPTED_A, SCRIPTED_C, SCRIPTED_B];
  const first = await rankPieces({ model: 'lead/model', pieces, runAgent: agent.runAgent });
  const reversed = pieces.toReversed();
  const second = await rankPieces({ model: 'lead/model', pieces: reversed, runAgent: agent.runAgent });
  const firstPaths = first.pieces.map((piece) => piece.path);
  const secondPaths = second.pieces.map((piece) => piece.path);

  assert.deepEqual(firstPaths, ['src/b.ts', 'src/c.ts', 'src/a.ts']);
  assert.deepEqual([secondPaths, first.costUsd], [firstPaths, 0.02]);
}

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (one ranked piece needs no job). */
async function checkNoJob(): Promise<void> {
  const agent = buildFakeAgent({ outcomes: [] });
  const ranked = await rankPieces({ model: 'lead/model', pieces: [SCRIPTED_A, UNGOVERNED], runAgent: agent.runAgent });
  const paths = ranked.pieces.map((piece) => piece.path);

  assert.deepEqual([paths, agent.inputs.length, ranked.costUsd], [['src/x.ts', 'src/a.ts'], 0, 0]);
}

/** Production runtime files always outrank larger test suites, docs, examples, and type declarations. */
async function checkProductionOutranksTestsAndDocs(): Promise<void> {
  const bigTest = buildPiece({ path: 'interp/interp_test.go', settled: 'no_contract', size: 100_000 });
  const bigDocs = buildPiece({ path: 'docs/guide.md', settled: 'no_contract', size: 50_000 });
  const bigTypes = buildPiece({ path: 'types/index.d.ts', settled: 'no_contract', size: 40_000 });
  const smallProd = buildPiece({ path: 'interp/interp.go', settled: 'no_contract', size: 500 });
  const agent = buildFakeAgent({ outcomes: [] });
  const ranked = await rankPieces({ model: 'lead/model', pieces: [bigTest, bigDocs, bigTypes, smallProd], runAgent: agent.runAgent });
  const paths = ranked.pieces.map((piece) => piece.path);

  assert.deepEqual(paths, ['interp/interp.go', 'interp/interp_test.go', 'docs/guide.md', 'types/index.d.ts']);
}

/** Ungoverned production pieces (>= 2) are ranked by bug likelihood so core engines run ahead of boilerplate tables. */
async function checkUngovernedProductionPiecesRankedByBugLikelihood(): Promise<void> {
  const tables = buildPiece({ path: 'src/tables.py', settled: 'no_contract', size: 20_000 });
  const parser = buildPiece({ path: 'src/parser.py', settled: 'no_contract', size: 8_000 });
  const submitted = buildSubmitted({ submitted: { order: ['src/parser.py', 'src/tables.py'] } });
  const agent = buildFakeAgent({ outcomes: [submitted] });
  const ranked = await rankPieces({ model: 'lead/model', pieces: [tables, parser], runAgent: agent.runAgent });
  const paths = ranked.pieces.map((piece) => piece.path);

  assert.deepEqual(paths, ['src/parser.py', 'src/tables.py']);
  assert.equal(agent.inputs.length, 1);
}

void describe('rankPieces', () => {
  void it('puts the weakest tiers first and the rest in the order the job submits', async () => await checkRankOrder());
  void it('skips LLM ranking of script-settled pieces when ungoverned production work exists', async () => await checkSkipsRestRankingWhenUngovernedExists());
  void it('falls back to the larger file first when the job fails, the same for any input order', async () => await checkFallback());
  void it('runs no job for a single ranked piece', async () => await checkNoJob());
  void it('ranks production source code ahead of larger tests, docs, and type declarations', async () => await checkProductionOutranksTestsAndDocs());
  void it('ranks multiple ungoverned production pieces by bug likelihood', async () => await checkUngovernedProductionPiecesRankedByBugLikelihood());
});
