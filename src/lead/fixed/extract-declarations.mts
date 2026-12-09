/** Language-aware extraction of top-level public surface symbol declarations from comment-stripped source. */

import { extname } from 'node:path';
import { stripComments } from './strip-comments.mts';
import { MIN_NAME_LENGTH } from './constants.mts';

/** Coarse syntax family used to pick comment and declaration rules. */
type SyntaxFamily = 'go' | 'hash' | 'js' | 'other' | 'python' | 'rust';

const EXTENSION_FAMILIES: ReadonlyMap<string, SyntaxFamily> = new Map([
  ['.bash', 'hash'],
  ['.cjs', 'js'],
  ['.cts', 'js'],
  ['.go', 'go'],
  ['.js', 'js'],
  ['.jsx', 'js'],
  ['.mjs', 'js'],
  ['.mts', 'js'],
  ['.py', 'python'],
  ['.pyi', 'python'],
  ['.rb', 'hash'],
  ['.rs', 'rust'],
  ['.sh', 'hash'],
  ['.toml', 'hash'],
  ['.ts', 'js'],
  ['.tsx', 'js'],
  ['.yaml', 'hash'],
  ['.yml', 'hash'],
  ['.zsh', 'hash'],
]);

/** Lowercase language keywords never frozen as surface symbols; capitalized public types like `Type` or `Module` are kept. */
const KEYWORDS: ReadonlySet<string> = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default', 'defer', 'delete',
  'elif', 'else', 'enum', 'export', 'extends', 'extern', 'false', 'finally', 'for', 'from', 'func', 'function',
  'goto', 'impl', 'import',
  'interface',
  'let',
  'match',
  'mod',
  'module',
  'namespace',
  'new',
  'nil',
  'none',
  'null',
  'package',
  'pass',
  'private',
  'protected',
  'pub',
  'public',
  'raise',
  'return',
  'self',
  'static',
  'struct',
  'super',
  'switch',
  'this',
  'throw',
  'trait',
  'true',
  'try',
  'type',
  'undefined',
  'unsafe',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

const JS_DECLARATION = /^export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:const\s+enum|function\*?|class|interface|type|enum|const|let|var|namespace)\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v;
const JS_REEXPORT = /^export\s+(?:type\s+)?\{(?<list>[^\}]+)\}/gmv;

const RUST_PATTERNS = [
  /^pub(?:\([^\)]*\))?\s+(?:default\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?(?:fn|struct|enum|trait|type|const|static|mod|union)\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
  /^macro_rules!\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
] as const;

const RUST_PUB_USE = /^pub(?:\([^\)]*\))?\s+use\s+(?<spec>[^;]+);/gmv;

const GO_PATTERNS = [
  /^func\s+(?:\([^\)]*\)\s+)?(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
  /^(?:type|const|var)\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
] as const;

const GO_GROUP_BLOCK = /^(?:const|type|var)\s*\((?<body>[^\)]*)\)/gmv;
const GO_GROUP_NAMES = /^(?<names>[A-Za-z][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z][A-Za-z0-9_]*)*)/v;

const PYTHON_PATTERNS = [
  /^(?:async\s+)?(?:def|class)\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
  /^(?<name>[A-Z][A-Z0-9_]{2,})\s*(?::[^=]+)?=/v,
] as const;

const OTHER_PATTERNS = [
  /^(?:public|protected|private)?\s*(?:static\s+)?(?:final\s+)?(?:abstract\s+)?(?:class|interface|enum|record)\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
  /^(?:async\s+)?(?:def|class|func|function)\s+(?<name>[A-Za-z][A-Za-z0-9_]*)/v,
  /^(?<name>[A-Z][A-Z0-9_]{2,})\s*=/v,
] as const;

const WORD = /[A-Za-z_][A-Za-z0-9_]*/gv;
const HASH_FAMILIES: ReadonlySet<SyntaxFamily> = new Set(['hash', 'python']);
const RUST_SKIP_SEGMENTS: ReadonlySet<string> = new Set(['*', 'self']);

function readSyntaxFamily(path: string): SyntaxFamily {
  const ext = extname(path).toLowerCase();

  return EXTENSION_FAMILIES.get(ext) ?? 'other';
}

function isSurfaceSymbol(name: string): boolean {
  return name.length >= MIN_NAME_LENGTH && !name.startsWith('_') && !KEYWORDS.has(name);
}

function listTopLevelLines(code: string): readonly string[] {
  return code
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0 && !/^\s/v.test(line));
}

type MatchLinePatternsInput = { readonly lines: readonly string[]; readonly patterns: readonly RegExp[] };

function matchLinePatterns({ lines, patterns }: MatchLinePatternsInput): readonly string[] {
  const matched: string[] = [];

  for (const line of lines) {
    for (const pattern of patterns) {
      const name = pattern.exec(line)?.groups?.['name'];

      if (name !== undefined && isSurfaceSymbol(name)) {
        matched.push(name);
      }
    }
  }

  return matched;
}

function parseReexportPart(part: string): string {
  const cleaned = part.trim().replace(/^type\s+/v, '');

  return cleaned.split(/\s+as\s+/v).at(-1)?.trim() ?? '';
}

function extractJsDeclarations(code: string): readonly string[] {
  const lines = listTopLevelLines(code);
  const declared = matchLinePatterns({ lines, patterns: [JS_DECLARATION] });
  const reexported: string[] = [];

  for (const match of code.matchAll(JS_REEXPORT)) {
    const list = match.groups?.['list'] ?? '';
    const aliases = list.split(',').map((part) => parseReexportPart(part)).filter((alias) => isSurfaceSymbol(alias));

    reexported.push(...aliases);
  }

  return [...declared, ...reexported];
}

function parseRustUseEntry(entry: string): string {
  const alias = entry.trim().split(/\s+as\s+/v).at(-1)?.trim() ?? '';
  const segment = alias.split('::').at(-1)?.trim() ?? '';

  if (RUST_SKIP_SEGMENTS.has(segment)) {
    return '';
  }

  return segment;
}

function splitRustUseParts(spec: string): readonly string[] {
  const braced = /\{(?<items>[^\}]+)\}/v.exec(spec)?.groups?.['items'];

  if (braced === undefined) {
    return [spec];
  }

  return braced.split(',');
}

function parseRustUseSpec(spec: string): readonly string[] {
  return splitRustUseParts(spec).map((part) => parseRustUseEntry(part)).filter((name) => isSurfaceSymbol(name));
}

function extractRustDeclarations(code: string): readonly string[] {
  const lines = listTopLevelLines(code);
  const declared = matchLinePatterns({ lines, patterns: RUST_PATTERNS });
  const reexported: string[] = [];

  for (const match of code.matchAll(RUST_PUB_USE)) {
    const names = parseRustUseSpec(match.groups?.['spec'] ?? '');

    reexported.push(...names);
  }

  return [...declared, ...reexported];
}

function extractGoGroupNames(body: string): readonly string[] {
  const names: string[] = [];
  let depth = 0;

  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim();

    if (depth === 0 && line.length > 0) {
      const group = GO_GROUP_NAMES.exec(line)?.groups?.['names'] ?? '';
      const parsed = group.split(',').map((part) => part.trim()).filter((name) => isSurfaceSymbol(name));

      names.push(...parsed);
    }

    depth += (line.match(/\{/gv) ?? []).length - (line.match(/\}/gv) ?? []).length;
  }

  return names;
}

function extractGoDeclarations(code: string): readonly string[] {
  const lines = listTopLevelLines(code);
  const declared = matchLinePatterns({ lines, patterns: GO_PATTERNS });
  const grouped: string[] = [];

  for (const match of code.matchAll(GO_GROUP_BLOCK)) {
    const names = extractGoGroupNames(match.groups?.['body'] ?? '');

    grouped.push(...names);
  }

  return [...declared, ...grouped];
}

type ExtractDeclaredInput = { readonly code: string; readonly family: SyntaxFamily };

function readDeclaredForFamily({ code, family }: ExtractDeclaredInput): readonly string[] {
  switch (family) {
    case 'js': {
      return extractJsDeclarations(code);
    }
    case 'rust': {
      return extractRustDeclarations(code);
    }
    case 'go': {
      return extractGoDeclarations(code);
    }
    case 'python': {
      const lines = listTopLevelLines(code);

      return matchLinePatterns({ lines, patterns: PYTHON_PATTERNS });
    }
    case 'hash':
    case 'other': {
      const lines = listTopLevelLines(code);

      return matchLinePatterns({ lines, patterns: OTHER_PATTERNS });
    }
  }
}

/** Input of `parseFileSymbols`. */
type ParseFileSymbolsInput = Readonly<{ path: string; text: string }>;

/** Extracted distinct code words and top-level public surface symbols of one source file. */
export type FileSymbols = Readonly<{ declared: readonly string[]; path: string; words: readonly string[] }>;

/** Strips language-appropriate comments and extracts distinct surface words and public declarations of one file. */
export function parseFileSymbols({ path, text }: ParseFileSymbolsInput): FileSymbols {
  const family = readSyntaxFamily(path);
  const isHashLanguage = HASH_FAMILIES.has(family);
  const code = stripComments({ isGo: family === 'go', isHashLanguage, isRust: family === 'rust', text });
  const words = (code.match(WORD) ?? []).filter((word) => isSurfaceSymbol(word));
  const declared = readDeclaredForFamily({ code, family });

  return { declared: [...new Set(declared)], path, words: [...new Set(words)] };
}
