/** A cursor over the characters of one glob, as the engine's glob parser walks them. */
import { GlobError } from './glob-error.mts';

/** Input of the cursor: the glob it walks. */
type GlobCursorInput = { readonly glob: string };

type FailInput = { readonly reason: string };

/** Where the cursor stands, so a parser can step back. */
type CursorPlace = { readonly current: string; readonly position: number; readonly previous: string };

type RestoreInput = { readonly place: CursorPlace };

/** No character: before the first one and after the last one. */
export const NO_CHARACTER = '';

/** One code point. The engine's parser walks a glob by Unicode scalar values, and so does this cursor. */
const CODE_POINT = /./gsv;

/** Walks a glob one character (one code point) at a time, and remembers the current and the previous character. */
export class GlobCursor {
  readonly #characters: readonly string[];
  readonly #glob: string;
  readonly #state: { current: string; position: number; previous: string } = { current: NO_CHARACTER, position: 0, previous: NO_CHARACTER };

  constructor({ glob }: GlobCursorInput) {
    this.#glob = glob;
    const matches = glob.matchAll(CODE_POINT);

    this.#characters = Array.from(matches, (match) => match[0]);
  }

  /** Moves to the next character and returns it, or `NO_CHARACTER` past the end. */
  advance(): string {
    const state = this.#state;

    state.previous = state.current;
    state.current = this.#characters[state.position] ?? NO_CHARACTER;
    state.position += 1;

    return state.current;
  }

  /** The character after the current one, without moving. */
  readNext(): string {
    return this.#characters[this.#state.position] ?? NO_CHARACTER;
  }

  /** The character before the current one. */
  readPrevious(): string {
    return this.#state.previous;
  }

  /** The error that refuses the glob, with the reason. */
  fail({ reason }: FailInput): GlobError {
    const message = `the glob ${JSON.stringify(this.#glob)} is not valid: ${reason}`;

    return new GlobError({ message });
  }

  /** Where the cursor stands now. */
  save(): CursorPlace {
    return { ...this.#state };
  }

  /** Steps back to a saved place. */
  restore({ place }: RestoreInput): void {
    Object.assign(this.#state, place);
  }
}
