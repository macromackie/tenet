/** The error a test fake throws, such as a network that a replayed job must never use. */
import { Data } from 'effect';

/** A failure a test fake raises on purpose. */
export class TestError extends Data.TaggedError('TestError')<{ readonly message: string }> {}
