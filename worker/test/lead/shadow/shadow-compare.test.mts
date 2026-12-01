/** Tests of comparing clean versions with the original, run through the real sandbox. */

import { strict as assert } from 'node:assert';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { compareShadows, type ShadowComparison, type ShadowPiece, type ShadowVersion } from '../../../lead/index.mts';
import { makeProject, runIsolated } from '../../sandbox/index.mts';
import { SHADOW_CLAUSE, SHADOW_CONTRACT, SHADOW_PIECE } from './shadow-scene.mts';

const ORIGINAL = '/** Rounds a refund down to whole cents. */\nexport function floorCents(value: number): number {\n  return Math.ceil(value);\n}\n';
const FLOOR = 'export function floorCents(value: number): number {\n  return Math.floor(value);\n}\n';
const FLOOR_AGAIN = 'export const floorCents = (value: number): number => value - (value % 1);\n';
const IDENTITY = 'export function floorCents(value: number): number {\n  return value;\n}\n';
const EXITS = 'export function floorCents(): number {\n  process.exit(3);\n}\n';
const INPUTS = 'export default function generate(seed) {\n  return [[1.5 * seed], [2], [3.7]];\n}\n';

type RunCompareInput = { readonly context: TestContext; readonly piece?: ShadowPiece; readonly versions: readonly string[] };

async function runCompare({ context, piece = SHADOW_PIECE, versions }: RunCompareInput): Promise<ShadowComparison> {
  const root = await makeProject({ context, files: { [SHADOW_PIECE.path]: ORIGINAL } });
  const written: ShadowVersion[] = versions.map((code) => ({ code, inputs: INPUTS }));
  const compared = await compareShadows({ clause: SHADOW_CLAUSE, contract: SHADOW_CONTRACT, piece, root, runIsolated, versions: written });
  const sourceFolder = join(root, 'src');
  const file = join(root, SHADOW_PIECE.path);
  const listed = await readdir(sourceFolder);
  const text = await readFile(file, 'utf-8');

  assert.deepEqual([listed, text], [['floor.mts'], ORIGINAL], 'the project is never written');

  return compared;
}

/**
 * Clause: a-shadow-rewrite-is-written-without-the-original-body (clean versions that agree and differ from the original
 * give one candidate, which lists every such input for the second reader).
 */
async function checkAgreeingVersionsFindBug(context: TestContext): Promise<void> {
  const compared = await runCompare({ context, versions: [FLOOR, FLOOR_AGAIN] });

  assert.equal(compared.kind, 'compared');

  const inputs = compared.candidates.map((candidate) => Option.getOrElse(candidate.input, () => ''));
  const [first] = compared.candidates;
  const values = first?.findings.map((finding) => [finding.path, finding.observed, finding.expected]);

  assert.deepEqual([compared.inputs, compared.disagreements, inputs], [3, 0, ['floorCents(1.5)']]);

  const [failed] = first?.failures ?? [];

  assert.deepEqual([first?.source, first?.clause.id, first?.failures.length, values], ['shadow', SHADOW_CLAUSE.id, 1, [[SHADOW_PIECE.path, '2', '1']]]);
  assert.equal(failed?.by, 'check');
  assert.match(failed.output, /input: floorCents\(1\.5\)\noriginal: 2\nclean version 1: 1\nclean version 2: 1\n\ninput: floorCents\(3\.7\)\noriginal: 4\n/v);
}

/** Clause: a-shadow-rewrite-is-written-without-the-original-body (inputs where the clean versions disagree are dropped and counted). */
async function checkDisagreeingVersionsDropped(context: TestContext): Promise<void> {
  const compared = await runCompare({ context, versions: [FLOOR, FLOOR_AGAIN, IDENTITY] });

  assert.equal(compared.kind, 'compared');
  assert.deepEqual([compared.candidates.length, compared.disagreements, compared.inputs], [0, 2, 3]);
}

/** A harness that crashes yields no candidates and a reason. */
async function checkCrashIsReason(context: TestContext): Promise<void> {
  const compared = await runCompare({ context, versions: [FLOOR, EXITS] });

  assert.equal(compared.kind, 'failed');
  assert.match(compared.reason, /exit 3/v);
}

/** A piece in another language is not supported, and one that is not isolated is skipped, both without running anything. */
async function checkUnsupportedAndSkipped(context: TestContext): Promise<void> {
  const python = await runCompare({ context, piece: { ...SHADOW_PIECE, path: 'src/floor.py' }, versions: [FLOOR, FLOOR] });
  const shared = await runCompare({ context, piece: { ...SHADOW_PIECE, isIsolated: false }, versions: [FLOOR, FLOOR] });
  const boundary = await runCompare({ context, piece: { ...SHADOW_PIECE, kind: 'boundary' }, versions: [FLOOR, FLOOR] });

  assert.deepEqual([python.kind, shared.kind, boundary.kind], ['unsupported', 'skipped', 'skipped']);
}

void describe('lead compareShadows', () => {
  void it('reports inputs where every clean version agrees and the original differs', async (context) => await checkAgreeingVersionsFindBug(context));
  void it('drops and counts inputs where the clean versions disagree', async (context) => await checkDisagreeingVersionsDropped(context));
  void it('turns a crashing harness into a reason', async (context) => await checkCrashIsReason(context));
  void it('refuses other languages and pieces that are not isolated functions or machines', async (context) => await checkUnsupportedAndSkipped(context));
});
