/** Parsing `.gitignore` / `.git/info/exclude` lines into compiled ignore rules. */
import { Option } from 'effect';
import { splitLines } from '../../vocabulary/index.mts';

/** One compiled rule from a `.gitignore` or `.git/info/exclude` file. */
export type IgnoreRule = Readonly<{
  base: string;
  expression: RegExp;
  isAnchored: boolean;
  isDirectoryOnly: boolean;
  isNegated: boolean;
}>;

/** Input of `parseGitignore`. */
type ParseGitignoreInput = Readonly<{ base: string; text: string }>;

type PatternInput = Readonly<{ pattern: string }>;
type RawLineInput = Readonly<{ base: string; line: string }>;
type StripTrailingSpacesInput = Readonly<{ line: string }>;
type StepGlobResult = Readonly<{ nextIndex: number; source: string }>;
type StepGlobInput = Readonly<{ index: number; pattern: string }>;
type EscapeCharInput = Readonly<{ character: string }>;
type TextInput = Readonly<{ text: string }>;

const REGEX_META_CHARS: ReadonlySet<string> = new Set([
  '\\',
  '^',
  '$',
  '.',
  '+',
  '(',
  ')',
  '|',
  '{',
  '}',
  '[',
  ']',
  '/',
]);

const DOUBLE_STAR_SLASH = 3;
const DOUBLE_STAR_WIDTH = 2;

function stripTrailingSpaces({ line }: StripTrailingSpacesInput): string {
  let end = line.length;

  while (end > 0 && line[end - 1] === ' ') {
    if (end >= DOUBLE_STAR_WIDTH && line[end - DOUBLE_STAR_WIDTH] === '\\') {
      break;
    }

    end -= 1;
  }

  return line.slice(0, end);
}

function escapeMeta({ character }: EscapeCharInput): string {
  if (REGEX_META_CHARS.has(character)) {
    return `\\${character}`;
  }

  return character;
}

function advanceCharClass({ index, pattern }: StepGlobInput): StepGlobResult {
  const close = pattern.indexOf(']', index + 1);

  if (close === -1) {
    return { nextIndex: index + 1, source: String.raw`\[` };
  }

  const rawInner = pattern.slice(index + 1, close);
  const inner = rawInner.replaceAll('/', String.raw`\/`);

  if (inner.startsWith('!')) {
    const negated = inner.slice(1);

    return { nextIndex: close + 1, source: `[^${negated}]` };
  }

  return { nextIndex: close + 1, source: `[${inner}]` };
}

function advanceWildcard({ index, pattern }: StepGlobInput): Option.Option<StepGlobResult> {
  if (pattern.startsWith('**/', index)) {
    return Option.some({ nextIndex: index + DOUBLE_STAR_SLASH, source: '(?:.*/)?' });
  }

  if (pattern.startsWith('**', index)) {
    return Option.some({ nextIndex: index + DOUBLE_STAR_WIDTH, source: '.*' });
  }

  const character = pattern[index] ?? '';

  if (character === '*') {
    return Option.some({ nextIndex: index + 1, source: String.raw`[^\/]*` });
  }

  if (character === '?') {
    return Option.some({ nextIndex: index + 1, source: String.raw`[^\/]` });
  }

  return Option.none();
}

type AdvanceLiteralInput = Readonly<{ character: string; index: number; pattern: string }>;

function advanceEscapedOrLiteral({ character, index, pattern }: AdvanceLiteralInput): StepGlobResult {
  if (character === '\\' && index + 1 < pattern.length) {
    const escaped = pattern[index + 1] ?? '';
    const escapedToken = escapeMeta({ character: escaped });

    return { nextIndex: index + DOUBLE_STAR_WIDTH, source: escapedToken };
  }

  const literalToken = escapeMeta({ character });

  return { nextIndex: index + 1, source: literalToken };
}

function advanceGlobToken({ index, pattern }: StepGlobInput): StepGlobResult {
  const wildcard = advanceWildcard({ index, pattern });

  if (Option.isSome(wildcard)) {
    return wildcard.value;
  }

  const character = pattern[index] ?? '';

  if (character === '[') {
    return advanceCharClass({ index, pattern });
  }

  return advanceEscapedOrLiteral({ character, index, pattern });
}

function compileGitignorePattern({ pattern }: PatternInput): RegExp {
  const parts: string[] = ['^'];
  let index = 0;

  while (index < pattern.length) {
    const step = advanceGlobToken({ index, pattern });

    parts.push(step.source);

    index = step.nextIndex;
  }

  parts.push('$');

  const source = parts.join('');

  return new RegExp(source, 'v');
}

function stripLeadingEscape({ text }: TextInput): string {
  if (text.startsWith(String.raw`\#`) || text.startsWith(String.raw`\!\!`)) {
    return text.slice(1);
  }

  if (text.startsWith(String.raw`\!`)) {
    return text.slice(1);
  }

  return text;
}

function stripLeadingSlash({ text }: TextInput): string {
  if (text.startsWith('/')) {
    return text.slice(1);
  }

  return text;
}

function stripTrailingSlash({ text }: TextInput): string {
  if (text.endsWith('/')) {
    return text.slice(0, -1);
  }

  return text;
}

function stripLeadingBang({ text }: TextInput): string {
  if (text.startsWith('!')) {
    return text.slice(1);
  }

  return text;
}

type BuildRuleInput = Readonly<{ base: string; isNegated: boolean; raw: string }>;

function buildRule({ base, isNegated, raw }: BuildRuleInput): Option.Option<IgnoreRule> {
  const unescaped = stripLeadingEscape({ text: raw });
  const isDirectoryOnly = unescaped.endsWith('/');
  const withoutTrailing = stripTrailingSlash({ text: unescaped });

  if (withoutTrailing.length === 0) {
    return Option.none();
  }

  const isAnchored = withoutTrailing.includes('/');
  const normalized = stripLeadingSlash({ text: withoutTrailing });
  const expression = compileGitignorePattern({ pattern: normalized });

  return Option.some({ base, expression, isAnchored, isDirectoryOnly, isNegated });
}

function parseOneLine({ base, line }: RawLineInput): Option.Option<IgnoreRule> {
  const cleaned = stripTrailingSpaces({ line });

  if (cleaned.length === 0 || cleaned.startsWith('#')) {
    return Option.none();
  }

  const isNegated = cleaned.startsWith('!');
  const raw = stripLeadingBang({ text: cleaned });

  return buildRule({ base, isNegated, raw });
}

/** Parses `.gitignore` text for directory `base` (empty string at project root) into ordered `IgnoreRule`s. */
export function parseGitignore({ base, text }: ParseGitignoreInput): readonly IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  const lines = splitLines({ text });

  for (const line of lines) {
    const parsed = parseOneLine({ base, line: line.text });

    if (Option.isSome(parsed)) {
      rules.push(parsed.value);
    }
  }

  return rules;
}
