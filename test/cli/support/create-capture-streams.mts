/** In-memory `CliStreams` double capturing stdout and stderr for CLI tests. */
import type { CliStreams, Terminals } from 'tenet/cli';
import { createTypedKeys } from './create-typed-keys.mts';

const DEFAULT_TEST_WIDTH = 100;

/** Captured streams and buffers returned by `createCaptureStreams`. */
type CapturedStreams = Readonly<{
  readError: () => string;
  readOut: () => string;
  streams: CliStreams;
}>;

/** Input of `createCaptureStreams`. */
export type CreateCaptureStreamsInput = Readonly<{
  isAllTerminals?: boolean;
  keys?: string;
  terminals?: Terminals;
}>;

function resolveTerminals({ isAllTerminals = false, terminals }: CreateCaptureStreamsInput): Terminals {
  if (terminals !== undefined) {
    return terminals;
  }

  return {
    isStderrTerminal: isAllTerminals,
    isStdinTerminal: isAllTerminals,
    isStdoutTerminal: isAllTerminals,
    width: DEFAULT_TEST_WIDTH,
  };
}

/** Creates an in-memory `CliStreams` pair with captured stdout/stderr readers. */
export function createCaptureStreams(input: CreateCaptureStreamsInput): CapturedStreams {
  const { keys = '' } = input;
  const outChunks: string[] = [];
  const errorChunks: string[] = [];
  const resolvedTerminals = resolveTerminals(input);
  const keyReader = createTypedKeys({ keys });

  function writeOut(text: string): void {
    outChunks.push(text);
  }

  function writeError(text: string): void {
    errorChunks.push(text);
  }

  function readOut(): string {
    return outChunks.join('');
  }

  function readError(): string {
    return errorChunks.join('');
  }

  return {
    readError,
    readOut,
    streams: {
      error: { write: writeError },
      keys: keyReader,
      out: { write: writeOut },
      terminals: resolvedTerminals,
    },
  };
}
