/**
 * Turning glob tokens into a regular expression over the bytes of a path, as the engine's glob library does with `/`
 * as a literal separator. A path is matched as a string with one character per UTF-8 byte, so `?` matches one byte.
 */
import type { ClassRange, GlobToken } from './glob-token.mts';

/** Input of `buildGlobSource`: the tokens of one glob. */
type BuildGlobSourceInput = { readonly tokens: readonly GlobToken[] };

type WriteTokenInput = { readonly token: GlobToken };
type WriteCharacterInput = { readonly character: string };
type ReadCodePointInput = WriteCharacterInput;
type WriteRangesInput = { readonly ranges: readonly ClassRange[] };
type ClassToken = Extract<GlobToken, { readonly kind: 'class' }>;
type WriteClassInput = { readonly token: ClassToken };
type JoinBranchesInput = { readonly branches: readonly string[] };
type SplitRangeInput = { readonly range: ClassRange };

const SEPARATOR = '/';
const SEPARATOR_BYTE = String.raw`\x2f`;
const BYTE_ESCAPE = String.raw`\x`;
const HEX = 16;
const BYTE_DIGITS = 2;

/** The fixed source of each token kind that carries no characters. */
const FIXED_SOURCES = {
  any: `[^${SEPARATOR_BYTE}]`,
  recursive_middle: `(?:${SEPARATOR_BYTE}|${SEPARATOR_BYTE}.*${SEPARATOR_BYTE})`,
  recursive_prefix: `(?:${SEPARATOR_BYTE}?|.*${SEPARATOR_BYTE})`,
  recursive_suffix: `${SEPARATOR_BYTE}.*`,
  zero_or_more: `[^${SEPARATOR_BYTE}]*`,
} as const;

/** One character as its UTF-8 bytes, each escaped. */
function writeCharacter({ character }: WriteCharacterInput): string {
  const encoder = new TextEncoder();
  const bytes = [...encoder.encode(character)];

  const escaped = bytes.map((byte) => {
    const digits = byte.toString(HEX).padStart(BYTE_DIGITS, '0');

    return `${BYTE_ESCAPE}${digits}`;
  });

  return escaped.join('');
}

function writeRanges({ ranges }: WriteRangesInput): string {
  const written = ranges.map(({ first, last }) => {
    if (first === last) {
      return writeCharacter({ character: first });
    }

    return `${writeCharacter({ character: first })}-${writeCharacter({ character: last })}`;
  });

  return written.join('');
}

function readCodePoint({ character }: ReadCodePointInput): number {
  return character.codePointAt(0) ?? 0;
}

/** A class never matches `/`: a range that holds it is cut around it, as the engine cuts it. */
function splitRange({ range }: SplitRangeInput): readonly ClassRange[] {
  const first = readCodePoint({ character: range.first });
  const last = readCodePoint({ character: range.last });
  const separator = readCodePoint({ character: SEPARATOR });
  const below = { first: range.first, last: '.' };
  const above = { first: '0', last: range.last };

  if (first > separator || last < separator) {
    return [range];
  }

  return [...[below].filter(() => first < separator), ...[above].filter(() => last > separator)];
}

function writeClass({ token }: WriteClassInput): string {
  if (token.isNegated) {
    return `[^${SEPARATOR_BYTE}${writeRanges({ ranges: token.ranges })}]`;
  }

  const ranges = token.ranges.flatMap((range) => splitRange({ range }));

  return `[${writeRanges({ ranges })}]`;
}

/** An empty branch is dropped, and a group with no branch left matches the empty text. */
function joinBranches({ branches }: JoinBranchesInput): string {
  const kept = branches.filter((branch) => branch.length > 0);

  if (kept.length === 0) {
    return '';
  }

  return `(?:${kept.join('|')})`;
}

function writeToken({ token }: WriteTokenInput): string {
  if (token.kind === 'alternates') {
    const branches = token.branches.map((tokens) => tokens.map((one) => writeToken({ token: one })).join(''));

    return joinBranches({ branches });
  }

  if (token.kind === 'class') {
    return writeClass({ token });
  }

  if (token.kind === 'literal') {
    return writeCharacter({ character: token.character });
  }

  return FIXED_SOURCES[token.kind];
}

/** The anchored source of a glob's expression. A glob that is only `**` matches every path. */
export function buildGlobSource({ tokens }: BuildGlobSourceInput): string {
  const [only] = tokens;

  if (tokens.length === 1 && only?.kind === 'recursive_prefix') {
    return '^.*$';
  }

  const written = tokens.map((token) => writeToken({ token }));

  return `^${written.join('')}$`;
}
