/** Tests of the signature view a shadow writer gets, and of how a piece is chosen for shadow rewrites. */

import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import { readShadowPiece, SignatureScan } from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { makeProject } from '../../sandbox/index.mts';
import { SHADOW_CONTRACT } from './shadow-scene.mts';

/** Every body below holds this word, so a view that holds it leaks a body. */
const SECRET = 'SECRET';

/** A module with one body of each form a view must hide. */
const MODULE = [
  "import type { Cents } from './cents.ts';",
  '',
  '/** Rounds a refund down to whole cents. A brace in a comment } stays. */',
  'export function floorCents(value: number, opts: { mode: string }): number {',
  "  const close = '}'; // }",
  '  return Math.floor(value) + SECRET.length + /[}]/v.source.length;',
  '}',
  '',
  'export const half = (value: number): number =>',
  '  value / 2 + SECRET.length',
  '  + 1;',
  'const LIMIT = SECRET.length * 2',
  'export type Mode = { name: string; apply: (value: number) => number };',
  'export interface Box { width: number }',
  'export const round = function (value) { return SECRET; };',
  `const text = \`a \${ { b: SECRET }.b } c\`;`,
  'export class Ledger { add() { return SECRET; } }',
  'if (LIMIT) { SECRET; }',
  '',
].join('\n');

/** The declarations the view keeps, in order. */
const KEPT = [
  "import type { Cents } from './cents.ts';",
  '/** Rounds a refund down to whole cents. A brace in a comment } stays. */',
  'export function floorCents(value: number, opts: { mode: string }): number { … }',
  'export const half = (value: number): number => …',
  'const LIMIT = …',
  'export type Mode = { name: string; apply: (value: number) => number };',
  'export interface Box { width: number }',
  'export const round = function (value) { … };',
  'export class Ledger { … }',
] as const;

type ReadViewInput = { readonly text: string };

/** The signature view of a module's text, or the text `none`. */
function readView({ text }: ReadViewInput): string {
  const view = new SignatureScan({ text }).readView();
  const signature = Option.map(view, (found) => found.signature);

  return Option.getOrElse(signature, () => 'none');
}

/** Clause: a-shadow-rewrite-is-written-without-the-original-body (every body, initializer and expression body is hidden). */
function checkBodiesHidden(): void {
  const view = readView({ text: MODULE });
  const missing = KEPT.filter((line) => !view.includes(line));
  const isLeaked = view.includes(SECRET);

  assert.deepEqual([isLeaked, missing], [false, []]);
}

/** Clause: a-shadow-rewrite-is-written-without-the-original-body (text that does not tokenize gives no view rather than a leak). */
function checkMisreadRefused(): void {
  const views = ["export function f() { return '; }\n", 'export function f() { return 1;\n', 'export const f = () => `${ x\n'].map((text) => readView({ text }));

  assert.deepEqual(views, ['none', 'none', 'none']);
}

type ReadPieceInput = { readonly context: TestContext; readonly contract?: Partial<Contract>; readonly text: string };

/** The piece the contract's one file makes, or why it gets no shadow. */
async function readPiece({ context, contract = {}, text }: ReadPieceInput): Promise<string> {
  const root = await makeProject({ context, files: { 'src/floor.mts': text } });
  const read = await readShadowPiece({ contract: { ...SHADOW_CONTRACT, kind: 'function', ...contract }, root });

  if (Result.isFailure(read)) {
    return `${read.failure.kind}: ${read.failure.reason}`;
  }

  const { piece } = read.success;
  const isolated = String(piece.isIsolated);

  return `${piece.entry} isolated=${isolated}`;
}

/** A file that loads only built-in modules runs in isolation, and one that imports project code does not. */
async function checkIsolation(context: TestContext): Promise<void> {
  const alone = await readPiece({ context, text: "import { strict } from 'node:assert';\nimport type { X } from './x.ts';\nexport function floorCents(v) { return v; }\n" });
  const shared = await readPiece({ context, text: "import { round } from './round.mts';\nexport const floorCents = (v) => round(v);\n" });
  const dynamic = await readPiece({ context, text: "export async function floorCents(v) { return (await import('./x.mjs')).f(v); }\n" });

  assert.deepEqual([alone, shared, dynamic], ['floorCents isolated=true', 'floorCents isolated=false', 'floorCents isolated=false']);
}

/** A file with no or several exported functions, a boundary contract, a folder piece and another language get none. */
async function checkSkips(context: TestContext): Promise<void> {
  const two = await readPiece({ context, text: 'export function a() {}\nexport const b = () => 1;\n' });
  const boundary = await readPiece({ context, contract: { kind: 'boundary' }, text: 'export function a() {}\n' });
  const folder = await readPiece({ context, contract: { governed: ['src/floor.mts', 'src/b.mts'] }, text: '' });
  const python = await readPiece({ context, contract: { governed: ['src/floor.py'] }, text: '' });

  assert.deepEqual([two, boundary, folder, python], [
    'skipped: src/floor.mts must export exactly one function to be compared, and it exports 2',
    'skipped: a boundary contract gets no shadow rewrite',
    'skipped: the contract governs 2 files, and a shadow rewrites one',
    'unsupported: shadow rewrites are not supported for src/floor.py: only TypeScript and JavaScript are',
  ]);
}

void describe('lead shadow source', () => {
  void it('hides every body and keeps declarations and doc comments', () => {
    checkBodiesHidden();
  });
  void it('gives no view of text it cannot tokenize', () => {
    checkMisreadRefused();
  });
  void it('decides isolation from what the file loads at run time', async (context) => await checkIsolation(context));
  void it('skips pieces that are not one file with one exported function', async (context) => await checkSkips(context));
});
