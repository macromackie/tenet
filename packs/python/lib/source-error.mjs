/** A scan failure: the source is not valid Python, so no check can decide it. */
export class SourceError extends Error {
  /** @param {{ message: string, offset: number }} input */
  constructor({ message, offset }) {
    super(message);

    this.offset = offset;
  }
}
