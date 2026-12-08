/**
 * Parsing one glob into tokens by the rules of the engine's glob library (globset 0.4.22, with `/` as the only
 * separator and backslash escapes), so the worker and the engine read every glob alike.
 */
import { GlobCursor, NO_CHARACTER } from './glob-cursor.mts';
import type { GlobToken } from './glob-token.mts';
import { parseGlobClass } from './parse-glob-class.mts';

/** Input of `parseGlob`: the pattern, without a leading `!`. */
type ParseGlobInput = { readonly glob: string };

type PushInput = { readonly token: GlobToken };
type ParseCharacterInput = { readonly character: string };
type ParseOtherInput = ParseCharacterInput;
type ReplaceStarsInput = { readonly isSuffix: boolean };
type ParseDoubleStarInput = { readonly previous: string };

const STAR = '*';
const SEPARATOR = '/';
const ZERO_OR_MORE = { kind: 'zero_or_more' } as const;

/** What may stand before a `**` that starts a branch of a `{`. */
const BRANCH_STARTS: ReadonlySet<string> = new Set([',', '{']);

/** What may stand after a `**` that ends a branch of a `{`. */
const BRANCH_ENDS: ReadonlySet<string> = new Set([',', '}']);

/** What may follow a `**` that fills a whole name. */
const NAME_ENDS: ReadonlySet<string> = new Set([NO_CHARACTER, SEPARATOR]);

/** The recursive tokens that a later recursive `**` leaves in place. */
const KEPT_KINDS: ReadonlySet<GlobToken['kind']> = new Set(['recursive_prefix', 'recursive_suffix']);

/**
 * Reads one glob. Like the engine's parser, it keeps every open branch in one list, the root first, and the index
 * where each open `{` starts its branches. The last open branch takes the tokens. Each method mirrors the engine's step of the same purpose.
 */
class GlobParser {
  readonly #cursor: GlobCursor;
  readonly #root: GlobToken[] = [];
  readonly #starts: number[] = [];
  readonly #branches: GlobToken[][] = [this.#root];

  constructor({ glob }: ParseGlobInput) {
    this.#cursor = new GlobCursor({ glob });
  }

  /** Reads the whole glob, or throws `GlobError`. */
  parse(): readonly GlobToken[] {
    for (let character = this.#cursor.advance(); character !== NO_CHARACTER; character = this.#cursor.advance()) {
      this.#parseCharacter({ character });
    }

    if (this.#starts.length > 0) {
      throw this.#cursor.fail({ reason: 'a { has no closing }' });
    }

    return this.#root;
  }

  /** Adds a token to the last open branch, as the engine's parser does. */
  #push({ token }: PushInput): void {
    const branch = this.#branches.at(-1);

    if (branch === undefined) {
      throw this.#cursor.fail({ reason: 'a } has no opening {' });
    }

    branch.push(token);
  }

  /** Whether the last open branch has no token yet. */
  #isBranchEmpty(): boolean {
    const branch = this.#branches.at(-1);

    return branch === undefined || branch.length === 0;
  }

  #parseCharacter({ character }: ParseCharacterInput): void {
    switch (character) {
      case '?': {
        this.#push({ token: { kind: 'any' } });

        return;
      }
      case STAR: {
        this.#parseStar();

        return;
      }
      case '[': {
        this.#parseClass();

        return;
      }
      default: {
        this.#parseOther({ character });
      }
    }
  }

  #parseOther({ character }: ParseOtherInput): void {
    switch (character) {
      case '{': {
        this.#openGroup();

        return;
      }
      case '}': {
        this.#closeGroup();

        return;
      }
      case ',': {
        this.#parseComma();

        return;
      }
      case '\\': {
        this.#parseBackslash();

        return;
      }
      default: {
        this.#push({ token: { character, kind: 'literal' } });
      }
    }
  }

  #parseClass(): void {
    const token = parseGlobClass({ cursor: this.#cursor });

    this.#push({ token });
  }

  #openGroup(): void {
    this.#starts.push(this.#branches.length);
    this.#branches.push([]);
  }

  /** The branches of the group leave the list, so its `{` sits in the last open branch again, which takes them. */
  #closeGroup(): void {
    const start = this.#starts.pop();

    if (start === undefined) {
      throw this.#cursor.fail({ reason: 'a } has no opening {' });
    }

    const branches = this.#branches.splice(start);

    this.#push({ token: { branches, kind: 'alternates' } });
  }

  /** A comma starts the next branch of the open `{`, and is a plain comma outside one. */
  #parseComma(): void {
    if (this.#starts.length === 0) {
      this.#push({ token: { character: ',', kind: 'literal' } });

      return;
    }

    this.#branches.push([]);
  }

  #parseBackslash(): void {
    const character = this.#cursor.advance();

    if (character === NO_CHARACTER) {
      throw this.#cursor.fail({ reason: 'it ends with a lone backslash' });
    }

    this.#push({ token: { character, kind: 'literal' } });
  }

  #pushStars(): void {
    this.#push({ token: ZERO_OR_MORE });
    this.#push({ token: ZERO_OR_MORE });
  }

  /** A `*`, or a `**`. */
  #parseStar(): void {
    if (this.#cursor.readNext() !== STAR) {
      this.#push({ token: ZERO_OR_MORE });

      return;
    }

    const previous = this.#cursor.readPrevious();

    this.#cursor.advance();
    this.#parseDoubleStar({ previous });
  }

  /** A `**` is recursive when it fills a whole name, and two `*` otherwise. `previous` is the character before it. */
  #parseDoubleStar({ previous }: ParseDoubleStarInput): void {
    if (this.#isBranchEmpty()) {
      this.#parseLeadingStars();

      return;
    }

    const isAfterBranchStart = this.#starts.length > 0 && BRANCH_STARTS.has(previous);

    if (previous !== SEPARATOR && !isAfterBranchStart) {
      this.#pushStars();

      return;
    }

    this.#parseRecursiveEnd();
  }

  /** A `**` that starts a branch is a recursive prefix when a `/` or the end follows it. */
  #parseLeadingStars(): void {
    const next = this.#cursor.readNext();

    if (!NAME_ENDS.has(next)) {
      this.#pushStars();

      return;
    }

    this.#push({ token: { kind: 'recursive_prefix' } });
    this.#cursor.advance();
  }

  /** A `**` after a name: a recursive suffix at an end, a recursive middle before a `/`, and two `*` otherwise. */
  #parseRecursiveEnd(): void {
    const next = this.#cursor.readNext();
    const isBranchEnd = this.#starts.length > 0 && BRANCH_ENDS.has(next);
    const isSuffix = next === NO_CHARACTER || isBranchEnd;

    if (!isSuffix && next !== SEPARATOR) {
      this.#pushStars();

      return;
    }

    if (!isBranchEnd) {
      this.#cursor.advance();
    }

    this.#replaceStars({ isSuffix });
  }

  /** The token before a recursive `**`, its `/`, gives way to it, unless it is itself a recursive prefix or suffix. */
  #replaceStars({ isSuffix }: ReplaceStarsInput): void {
    const branch = this.#branches.at(-1) ?? [];
    const isKept = branch.slice(-1).some((token) => KEPT_KINDS.has(token.kind));

    if (isKept) {
      return;
    }

    branch.pop();

    if (isSuffix) {
      this.#push({ token: { kind: 'recursive_suffix' } });

      return;
    }

    this.#push({ token: { kind: 'recursive_middle' } });
  }
}

/** Parses a glob into tokens, or throws `GlobError` with the reason the engine refuses it. */
export function parseGlob({ glob }: ParseGlobInput): readonly GlobToken[] {
  const parser = new GlobParser({ glob });

  return parser.parse();
}
