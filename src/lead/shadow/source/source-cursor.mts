/** Reading tokens and bracket groups of brace-language source text, without parsing it. */
import { advanceChar } from './advance-char.mts';
import {
  CLOSERS,
  CLOSING_BRACKETS,
  CONTINUATION_ENDS,
  CONTINUATION_STARTS,
  PAIR,
  QUOTE_MARKS,
  QUOTED,
  REGEX_LITERAL,
  REGEX_PRECEDERS,
  REGEX_WORDS,
  TEMPLATE_TEXT,
} from './constants.mts';
import type { CodeChar, GroupEnd, Move, NextMove, Rule, TokenEnd } from './types.mts';

/** Input of the `SourceCursor` constructor. */
type SourceCursorInput = { readonly text: string };

/** Input of `SourceCursor.readToken`. `after` is the last code character before `at`, empty at the start. */
type ReadTokenInput = { readonly after: string; readonly at: number };

/** A position in the text. */
type AtInput = { readonly at: number };

type WalkInput = AtInput & { readonly after: string; readonly rule: Rule };
type MoveInput = Omit<NextMove, 'kind'> & { readonly rule: Rule };
type IsContinuedInput = CodeChar;
type ReadUntilInput = AtInput & { readonly marker: string; readonly open: boolean };
type MatchAtInput = AtInput & { readonly pattern: RegExp };
type ReadTokenAfterInput = { readonly after: string; readonly token: TokenEnd };

const OPEN = { kind: 'open' } as const satisfies GroupEnd & TokenEnd;
const CODE = { kind: 'code' } as const satisfies TokenEnd;
const STOP_OPEN = { end: OPEN, kind: 'done' } as const satisfies Move;

const WORD_CHAR = /[\w$]/v;
const TRAILING_WORD = /[\w$]+$/v;

/** The last code character after a token: a comment changes nothing, and a literal is an operand. */
function readTokenAfter({ after, token }: ReadTokenAfterInput): string {
  if (token.kind === 'literal') {
    return 'a';
  }

  return after;
}

/** A walk that ends at the text's end with the group still open. */
function endOpen(): GroupEnd {
  return OPEN;
}

/** A walk that ends at the text's end with the statement closed there. */
function endClosed(index: number): GroupEnd {
  return { end: index, kind: 'closed' };
}

/** A stop that closes the group or statement at `end`. */
function stopAt(end: number): Move {
  return { end: { end, kind: 'closed' }, kind: 'done' };
}

/** Input of `findClose`: a position in the text. */
type FindCloseInput = AtInput;

/** Input of `findStatementEnd`: a position in the text. */
type FindStatementEndInput = AtInput;

/** Input of `#skipGroup`: a position in the text. */
type SkipGroupInput = AtInput;

/** Input of `#readLiteral`: a position and the code character before it, as for `readToken`. */
type ReadLiteralInput = ReadTokenInput;

/** Input of `#canStartRegex`: a position and the code character before it, as for `readToken`. */
type CanStartRegexInput = ReadTokenInput;

/** Input of `#readSticky`: a position and a sticky pattern, as for `#matchAt`. */
type ReadStickyInput = MatchAtInput;

/** Input of `#readTemplate`: a position in the text. */
type ReadTemplateInput = AtInput;

/**
 * Reads comments, string, template and regular expression literals, and bracket groups of JavaScript-like text. A
 * token that never ends, or a bracket that closes the wrong group, is `open`, so a caller can refuse the text.
 */
export class SourceCursor {
  readonly #text: string;

  constructor({ text }: SourceCursorInput) {
    this.#text = text;
  }

  /** The comment or literal that starts at `at`, if one does. */
  readToken({ after, at }: ReadTokenInput): TokenEnd {
    const pair = this.#text.slice(at, at + PAIR);

    if (pair === '//') {
      return this.#readUntil({ at, marker: '\n', open: false });
    }

    if (pair === '/*') {
      return this.#readUntil({ at, marker: '*/', open: true });
    }

    return this.#readLiteral({ after, at });
  }

  /** From an opening bracket at `at`, the position after its closing bracket. */
  findClose({ at }: FindCloseInput): GroupEnd {
    const expected: string[] = [];

    function decide(input: CodeChar): Move {
      const closer = CLOSERS.get(input.char);

      if (closer !== undefined) {
        expected.push(closer);
      } else if (CLOSING_BRACKETS.has(input.char) && expected.pop() !== input.char) {
        return STOP_OPEN;
      }

      if (expected.length === 0) {
        return stopAt(input.index + 1);
      }

      return advanceChar(input);
    }

    return this.#walk({ after: '', at, rule: { decide, endAt: endOpen } });
  }

  /**
   * From `at`, the end of an expression statement: after its `;`, or at the line break that ends it. A line break ends
   * it unless the line ends with an operator or the next line starts with one. Bracket groups are skipped whole.
   */
  findStatementEnd({ at }: FindStatementEndInput): GroupEnd {
    const decide = (input: CodeChar): Move => this.#decideStatement(input);

    return this.#walk({ after: '=', at, rule: { decide, endAt: endClosed } });
  }

  #decideStatement(input: CodeChar): Move {
    const { char, index } = input;

    if (CLOSERS.has(char)) {
      return this.#skipGroup({ at: index });
    }

    if (char === ';') {
      return stopAt(index + 1);
    }

    if (CLOSING_BRACKETS.has(char) || (char === '\n' && !this.#isContinued(input))) {
      return stopAt(index);
    }

    return advanceChar(input);
  }

  #skipGroup({ at }: SkipGroupInput): Move {
    const group = this.findClose({ at });

    if (group.kind === 'open') {
      return STOP_OPEN;
    }

    return { after: ')', index: group.end, kind: 'next' };
  }

  #walk({ after, at, rule }: WalkInput): GroupEnd {
    let move: Move = { after, index: at, kind: 'next' };

    while (move.kind === 'next') {
      move = this.#move({ ...move, rule });
    }

    return move.end;
  }

  #move({ after, index, rule }: MoveInput): Move {
    if (index >= this.#text.length) {
      return { end: rule.endAt(index), kind: 'done' };
    }

    const token = this.readToken({ after, at: index });
    const char = this.#text.charAt(index);

    if (token.kind === 'open') {
      return STOP_OPEN;
    }

    if (token.kind === 'code') {
      return rule.decide({ after, char, index });
    }

    return { after: readTokenAfter({ after, token }), index: token.end, kind: 'next' };
  }

  #readLiteral({ after, at }: ReadLiteralInput): TokenEnd {
    const char = this.#text.charAt(at);

    if (QUOTE_MARKS.has(char)) {
      return this.#readSticky({ at, pattern: QUOTED });
    }

    if (char === '`') {
      return this.#readTemplate({ at: at + 1 });
    }

    if (char === '/' && this.#canStartRegex({ after, at })) {
      return this.#readSticky({ at, pattern: REGEX_LITERAL });
    }

    return CODE;
  }

  #isContinued({ after, index }: IsContinuedInput): boolean {
    const rest = this.#text.slice(index).trimStart();
    const next = rest.charAt(0);

    return CONTINUATION_ENDS.has(after) || CONTINUATION_STARTS.has(next);
  }

  #canStartRegex({ after, at }: CanStartRegexInput): boolean {
    if (REGEX_PRECEDERS.has(after)) {
      return true;
    }

    const before = this.#text.slice(0, at).trimEnd();
    const word = TRAILING_WORD.exec(before)?.[0] ?? '';

    return WORD_CHAR.test(after) && REGEX_WORDS.has(word);
  }

  #readUntil({ at, marker, open }: ReadUntilInput): TokenEnd {
    const found = this.#text.indexOf(marker, at + PAIR);

    if (found === -1 && open) {
      return OPEN;
    }

    if (found === -1) {
      return { end: this.#text.length, kind: 'comment' };
    }

    return { end: found + marker.length - Number(!open), kind: 'comment' };
  }

  #readSticky({ at, pattern }: ReadStickyInput): TokenEnd {
    const length = this.#matchAt({ at, pattern });

    if (length === -1) {
      return OPEN;
    }

    return { end: at + length, kind: 'literal' };
  }

  /** The length of the sticky pattern's match at `at`, or -1 when it does not match there. A `*` pattern always matches. */
  #matchAt({ at, pattern }: MatchAtInput): number {
    const sticky = new RegExp(pattern.source, 'vy');

    sticky.lastIndex = at;

    const match = sticky.exec(this.#text);

    return match?.[0].length ?? -1;
  }

  /** From just inside a template literal, its end: text, then a substitution skipped as a group, until the backtick. */
  #readTemplate({ at }: ReadTemplateInput): TokenEnd {
    const index = at + this.#matchAt({ at, pattern: TEMPLATE_TEXT });
    const rest = this.#text.slice(index, index + PAIR);

    if (rest.startsWith('`')) {
      return { end: index + 1, kind: 'literal' };
    }

    if (rest !== '${') {
      return OPEN;
    }

    const group = this.findClose({ at: index + 1 });

    if (group.kind === 'open') {
      return OPEN;
    }

    return this.#readTemplate({ at: group.end });
  }
}
