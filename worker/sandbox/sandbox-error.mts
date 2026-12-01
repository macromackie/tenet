import { Data } from 'effect';

/** The machine cannot isolate a command. `message` says what to install or set. */
export class SandboxUnavailable extends Data.TaggedError('SandboxUnavailable')<{
  readonly cause?: unknown;
  readonly message: string;
}> {}
