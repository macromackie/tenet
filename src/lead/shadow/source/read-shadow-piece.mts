/** Deciding from a contract and its one governed file whether the piece can get shadow rewrites. */
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Option, Result } from 'effect';
import type { Contract } from '../../../protocol/index.mts';
import { SHADOW_EXTENSIONS, SHADOW_KINDS } from '../constants.mts';
import type { ShadowPiece, ShadowSkipped } from '../types.mts';
import { SignatureScan } from './signature-scan.mts';

/** Input of `readShadowPiece`. */
type ReadShadowPieceInput = { readonly contract: Contract; readonly root: string };

/** The piece the shadows are written for, and its signature view: declarations and doc comments with no body. */
export type ReadablePiece = { readonly piece: ShadowPiece; readonly signature: string };

/** A function declaration that is exported, by name. */
const EXPORTED_FUNCTION = /\bexport\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*(?<name>[\w$]+)/gv;

/** A binding that is exported and holds a function or an arrow, by name. */
const EXPORTED_ARROW = /\bexport\s+(?:const|let|var)\s+(?<name>[\w$]+)\s*(?::[^=]*)?=\s*(?:async\s+)?(?:function\b|\([^\(\)]*\)[^=;]*=>|[\w$]+\s*=>)/gv;

/** The statements that load a module at run time by its specifier: an import that is not type-only, and a re-export. */
const STATIC_LOADS = [
  /\bimport\s+(?!type\b)[^;'"]*?from\s*['"](?<specifier>[^'"]*)['"]/gv,
  /\bimport\s*['"](?<specifier>[^'"]*)['"]/gv,
  /\bexport\s+[^;'"]*?from\s*['"](?<specifier>[^'"]*)['"]/gv,
] as const;

/** A dynamic import or a `require`, which loads a module the text alone does not name for sure. */
const DYNAMIC_LOAD = /\b(?:import|require)\s*\(/v;

/** The specifier prefix of Node's built-in modules, the only imports a piece that runs in isolation may have. */
const BUILT_IN = 'node:';

type SkipInput = { readonly kind: ShadowSkipped['kind']; readonly reason: string };

/** A skipped piece. */
function skip({ kind, reason }: SkipInput): Result.Result<ReadablePiece, ShadowSkipped> {
  return Result.fail({ kind, reason });
}

/** The exported functions of a module's code view, each name once, in order. */
function listExportedFunctions(code: string): readonly string[] {
  const found = [...code.matchAll(EXPORTED_FUNCTION), ...code.matchAll(EXPORTED_ARROW)];
  const names = found.map((match) => match.groups?.['name'] ?? '');

  return [...new Set(names)];
}

/** Input of `isSelfContained`: the module's code view, and its whole text. */
type IsSelfContainedInput = { readonly code: string; readonly text: string };

/**
 * Whether the module loads only Node's built-in modules at run time. A type-only import loads nothing. Any other
 * import or re-export at the top level, or a dynamic import or `require` anywhere in the text, bodies included, makes
 * the piece depend on code outside it.
 */
function isSelfContained({ code, text }: IsSelfContainedInput): boolean {
  const loads = STATIC_LOADS.flatMap((pattern) => [...code.matchAll(pattern)]);
  const specifiers = loads.map((match) => match.groups?.['specifier'] ?? '');

  return !DYNAMIC_LOAD.test(text) && specifiers.every((specifier) => specifier.startsWith(BUILT_IN));
}

type ReadEntryInput = { readonly code: string; readonly path: string };

/** The module's one exported function, which the harness calls, or why there is not exactly one. */
function readEntry({ code, path }: ReadEntryInput): Result.Result<string, ShadowSkipped> {
  const exported = listExportedFunctions(code);
  const [entry] = exported;

  if (entry === undefined || exported.length > 1) {
    const count = String(exported.length);

    return Result.fail({ kind: 'skipped', reason: `${path} must export exactly one function to be compared, and it exports ${count}` });
  }

  return Result.succeed(entry);
}

type ReadPieceInput = { readonly contract: Contract; readonly path: string; readonly text: string };

/** The piece of a readable module: its one exported function is the entry, and its imports decide isolation. */
function readPiece({ contract, path, text }: ReadPieceInput): Result.Result<ReadablePiece, ShadowSkipped> {
  const scanned = new SignatureScan({ text }).readView();

  if (Option.isNone(scanned)) {
    return skip({ kind: 'skipped', reason: `${path} could not be read without its bodies, so no shadow is written` });
  }

  const { code, signature } = scanned.value;
  const kind = contract.kind ?? 'function';
  const entry = readEntry({ code, path });

  const isIsolated = isSelfContained({ code, text });

  return Result.map(entry, (name) => ({ piece: { entry: name, isIsolated, kind, path }, signature }));
}

type ReadSkipInput = { readonly contract: Contract };

/** Whether clean versions of the file can be written and run: TypeScript or JavaScript. */
function isSupportedPath(path: string): boolean {
  const extension = extname(path);

  return SHADOW_EXTENSIONS.has(extension);
}

/** Why the contract's piece gets no shadow before its file is read, none when it may get one. */
function readSkip({ contract }: ReadSkipInput): Option.Option<ShadowSkipped> {
  const [path = ''] = contract.governed;
  const kind = String(contract.kind);
  const count = String(contract.governed.length);

  if (contract.kind === null || !SHADOW_KINDS.has(contract.kind)) {
    return Option.some({ kind: 'skipped', reason: `a ${kind} contract gets no shadow rewrite` });
  }

  if (contract.governed.length !== 1) {
    return Option.some({ kind: 'skipped', reason: `the contract governs ${count} files, and a shadow rewrites one` });
  }

  if (!isSupportedPath(path)) {
    return Option.some({ kind: 'unsupported', reason: `shadow rewrites are not supported for ${path}: only TypeScript and JavaScript are` });
  }

  return Option.none();
}

/**
 * Reads the piece a contract governs for shadow rewrites. It must be one file of a `function` or `machine`
 * contract, in TypeScript or JavaScript, with exactly one exported function, which is the entry. It runs in isolation
 * when it loads nothing at run time but Node's built-in modules.
 */
export async function readShadowPiece({ contract, root }: ReadShadowPieceInput): Promise<Result.Result<ReadablePiece, ShadowSkipped>> {
  const skipped = readSkip({ contract });
  const [path = ''] = contract.governed;

  if (Option.isSome(skipped)) {
    return Result.fail(skipped.value);
  }

  const file = join(root, path);
  const text = await readFile(file, 'utf-8');

  return readPiece({ contract, path, text });
}
