import { Data } from 'effect';

/** An edit that did not apply. `index` is 0-based, and `message` names the edit, its path and why. */
export class EditError extends Data.TaggedError('EditError')<{
  readonly index: number;
  readonly message: string;
  readonly path: string;
}> {}
