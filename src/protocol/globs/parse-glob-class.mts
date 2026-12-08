/** Parsing a glob class, `[...]`, by the rules of the engine's glob library. */
import { Option } from 'effect';
import { type GlobCursor, NO_CHARACTER } from './glob-cursor.mts';
import type { ClassRange, GlobToken } from './glob-token.mts';
import { POSIX_CLASSES } from './posix-classes.mts';

/** Input of `parseGlobClass`: the cursor, which stands on the opening `[`. */
type ParseGlobClassInput = { readonly cursor: GlobCursor };

type ReadMemberInput = { readonly character: string };
type AddRangeInput = ReadMemberInput;
type ExtendRangeInput = ReadMemberInput;
type IsClassGoingOnInput = { readonly isFirst: boolean };
type ReadPosixRangesInput = { readonly name: string };
type AddPosixRangesInput = { readonly ranges: Option.Option<readonly ClassRange[]> };

/** The characters that negate a class when they open it. */
const NEGATIONS: ReadonlySet<string> = new Set(['!', '^']);

/** The characters that are plain members of a class when they come first in it. */
const FIRST_CHARACTERS: ReadonlySet<string> = new Set([']', '-']);

/** The longest POSIX class name: a longer name is no POSIX class. */
const MAX_POSIX_NAME_LETTERS = 8;
const LOWERCASE = /^[a-z]$/v;

/** The ranges of a POSIX class name, or none for an unknown name. */
function readPosixRanges({ name }: ReadPosixRangesInput): Option.Option<readonly ClassRange[]> {
  const ranges = POSIX_CLASSES.get(name);

  return Option.fromUndefinedOr(ranges);
}

/** Reads one class. Each method mirrors the engine's step of the same purpose. */
class ClassReader {
  readonly #cursor: GlobCursor;
  readonly #ranges: ClassRange[] = [];
  readonly #state: { isInRange: boolean; rangeFirst: string } = { isInRange: false, rangeFirst: NO_CHARACTER };

  constructor({ cursor }: ParseGlobClassInput) {
    this.#cursor = cursor;
  }

  /** Reads up to the closing `]`. A `-` that ends the class is a character. */
  read(): readonly ClassRange[] {
    let isFirst = true;

    while (this.#isClassGoingOn({ isFirst })) {
      isFirst = false;
    }

    if (this.#state.isInRange) {
      this.#addRange({ character: '-' });
    }

    return this.#ranges;
  }

  /** Reads one character, and tells whether the class goes on. A `]` or `-` that comes first is a character. */
  #isClassGoingOn({ isFirst }: IsClassGoingOnInput): boolean {
    const character = this.#cursor.advance();

    if (character === NO_CHARACTER) {
      throw this.#cursor.fail({ reason: 'a [ has no closing ]' });
    }

    if (isFirst && FIRST_CHARACTERS.has(character)) {
      this.#addRange({ character });

      return true;
    }

    if (character === ']') {
      return false;
    }

    this.#readMember({ character });

    return true;
  }

  #readMember({ character }: ReadMemberInput): void {
    if (character === '-') {
      this.#readDash();

      return;
    }

    if (character === '[' && !this.#state.isInRange && this.#cursor.readNext() === ':') {
      this.#readPosixClass();

      return;
    }

    if (this.#state.isInRange) {
      this.#extendRange({ character });
    } else {
      this.#addRange({ character });
    }

    this.#state.isInRange = false;
  }

  /** A `-` after a character opens a range, and a second `-` ends the range at `-`. */
  #readDash(): void {
    if (this.#state.isInRange) {
      this.#extendRange({ character: '-' });

      this.#state.isInRange = false;

      return;
    }

    this.#state.isInRange = true;
  }

  #addRange({ character }: AddRangeInput): void {
    this.#ranges.push({ first: character, last: character });

    this.#state.rangeFirst = character;
  }

  /** The last range now ends at `character`, which may not come before its start. */
  #extendRange({ character }: ExtendRangeInput): void {
    const first = this.#state.rangeFirst;

    if ((character.codePointAt(0) ?? 0) < (first.codePointAt(0) ?? 0)) {
      const range = `${first}-${character}`;

      const reason = `the range ${JSON.stringify(range)} runs backward`;

      throw this.#cursor.fail({ reason });
    }

    this.#ranges.pop();
    this.#ranges.push({ first, last: character });
  }

  /**
   * `[:name:]` adds the POSIX class's ranges. Text that is no `[:name:]` steps back and makes the `[` a plain
   * character; an unknown name in `[:name:]` makes the `[` a plain character and skips the name.
   */
  #readPosixClass(): void {
    const place = this.#cursor.save();

    this.#cursor.advance();

    const name = this.#readPosixName();

    if (Option.isNone(name)) {
      this.#cursor.restore({ place });
    }

    this.#state.isInRange = false;

    const ranges = Option.flatMap(name, (found) => readPosixRanges({ name: found }));

    this.#addPosixRanges({ ranges });
  }

  #addPosixRanges({ ranges }: AddPosixRangesInput): void {
    if (Option.isNone(ranges)) {
      this.#addRange({ character: '[' });

      return;
    }

    for (const range of ranges.value) {
      this.#ranges.push(range);

      this.#state.rangeFirst = range.first;
    }
  }

  /** The name up to `:]`, which is consumed, or none when the text is no POSIX class name. */
  #readPosixName(): Option.Option<string> {
    let name = '';

    for (let character = this.#cursor.advance(); ; character = this.#cursor.advance()) {
      if (character === ':' && this.#cursor.readNext() === ']') {
        this.#cursor.advance();

        return Option.some(name);
      }

      if (!LOWERCASE.test(character) || name.length >= MAX_POSIX_NAME_LETTERS) {
        return Option.none();
      }

      name += character;
    }
  }
}

/** Parses the class that starts at the cursor's `[`, or throws `GlobError`. */
export function parseGlobClass({ cursor }: ParseGlobClassInput): GlobToken {
  const next = cursor.readNext();
  const isNegated = NEGATIONS.has(next);

  if (isNegated) {
    cursor.advance();
  }

  const reader = new ClassReader({ cursor });
  const ranges = reader.read();

  return { isNegated, kind: 'class', ranges };
}
