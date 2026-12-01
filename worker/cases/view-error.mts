import { Data } from 'effect';

/** A failure that is not about one edit, such as a scope outside the project or a missing tree. */
export class ViewError extends Data.TaggedError('ViewError')<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
