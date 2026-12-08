/** The CLI's only handles to standard output, standard error, standard input, and process exit. */
import { once } from 'node:events';
import { Effect, Option } from 'effect';

/** The character a terminal sends for Ctrl-C when reading keys one at a time. */
export const INTERRUPT_KEY = '\u{0003}';

/** Default terminal width when stdout is not a terminal. */
const DEFAULT_WIDTH = 80;

/** A stream writer for CLI text output. */
export type TextWriter = Readonly<{
  write: (text: string) => void;
}>;

/** Reads single keypresses from a terminal or scripted test double. `Option.none()` signals EOF. */
export type KeyReader = Readonly<{
  readKey: () => Promise<Option.Option<string>>;
}>;

/** Which standard streams are attached to terminals, and the column width of stdout. */
export type Terminals = Readonly<{
  isStderrTerminal: boolean;
  isStdinTerminal: boolean;
  isStdoutTerminal: boolean;
  width: number;
}>;

/** Standard streams and terminal metadata used by one CLI run. */
export type CliStreams = Readonly<{
  error: TextWriter;
  keys: KeyReader;
  out: TextWriter;
  terminals: Terminals;
}>;

/** Process-bound streams plus process exit, opened once at the CLI entry point. */
export type ProcessStreams = Readonly<{
  error: TextWriter;
  exit: (input: Readonly<{ code: number }>) => never;
  keys: KeyReader;
  out: TextWriter;
  terminals: Terminals;
}>;

type DecodeChunkInput = Readonly<{ chunk: unknown }>;
type SplitCharactersInput = Readonly<{ text: string }>;
type CheckTtyInput = Readonly<{ stream: object }>;
type StdinRawStateInput = Readonly<{ isTty: boolean; wasRaw: boolean }>;
type ReadWidthInput = Readonly<{ isStdoutTerminal: boolean }>;
type ExitInput = Readonly<{ code: number }>;

function writeToStdout(text: string): void {
  process.stdout.write(text);
}

function writeToStderr(text: string): void {
  process.stderr.write(text);
}

function exitWithCode({ code }: ExitInput): never {
  process.exit(code);
}

function isStreamTerminal({ stream }: CheckTtyInput): boolean {
  return Reflect.get(stream, 'isTTY') === true;
}

function readStdoutWidth({ isStdoutTerminal }: ReadWidthInput): number {
  const columns = Reflect.get(process.stdout, 'columns');

  if (isStdoutTerminal && typeof columns === 'number' && columns > 0) {
    return columns;
  }

  return DEFAULT_WIDTH;
}

function decodeChunk({ chunk }: DecodeChunkInput): string {
  if (typeof chunk === 'string') {
    return chunk;
  }

  if (Buffer.isBuffer(chunk)) {
    return chunk.toString('utf-8');
  }

  return '';
}

function splitCharacters({ text }: SplitCharactersInput): readonly string[] {
  const chars: string[] = [];

  for (const character of text) {
    chars.push(character);
  }

  return chars;
}

function enterStdinRawMode(): StdinRawStateInput {
  const isTty = isStreamTerminal({ stream: process.stdin });
  const wasRaw = isTty && process.stdin.isRaw;

  if (isTty) {
    process.stdin.setRawMode(true);
  }

  return { isTty, wasRaw };
}

function leaveStdinRawMode({ isTty, wasRaw }: StdinRawStateInput): void {
  if (isTty) {
    process.stdin.setRawMode(wasRaw);
  }

  process.stdin.pause();
}

type WaitStdinInput = Readonly<{ signal: AbortSignal }>;

function waitStdinData({ signal }: WaitStdinInput): Effect.Effect<Option.Option<readonly string[]>, unknown> {
  return Effect.tryPromise(async () => {
    const args: readonly unknown[] = await once(process.stdin, 'data', { signal });
    const text = decodeChunk({ chunk: args[0] });
    const chars = splitCharacters({ text });

    return Option.some(chars);
  });
}

function waitStdinEnd({ signal }: WaitStdinInput): Effect.Effect<Option.Option<readonly string[]>, unknown> {
  return Effect.tryPromise(async () => {
    await once(process.stdin, 'end', { signal });

    return Option.none<readonly string[]>();
  });
}

function selectStdinEvent({ signal }: WaitStdinInput): Effect.Effect<Option.Option<readonly string[]>> {
  const dataEffect = waitStdinData({ signal });
  const endEffect = waitStdinEnd({ signal });
  const raced = Effect.race(dataEffect, endEffect);

  return Effect.orElseSucceed(raced, () => Option.none<readonly string[]>());
}

async function readStdinChunk(): Promise<Option.Option<readonly string[]>> {
  const rawState = enterStdinRawMode();
  const controller = new AbortController();

  process.stdin.resume();

  try {
    const settled = selectStdinEvent({ signal: controller.signal });

    return await Effect.runPromise(settled);
  } finally {
    controller.abort();
    leaveStdinRawMode(rawState);
  }
}

function createStdinKeyReader(): KeyReader {
  const buffered: string[] = [];

  async function readKey(): Promise<Option.Option<string>> {
    const queued = buffered.shift();

    if (queued !== undefined) {
      return Option.some(queued);
    }

    const chunk = await readStdinChunk();

    if (Option.isNone(chunk)) {
      return Option.none();
    }

    const [first, ...rest] = chunk.value;

    buffered.push(...rest);

    return Option.fromNullishOr(first);
  }

  return { readKey };
}

function readCurrentTerminals(): Terminals {
  const isStdoutTerminal = isStreamTerminal({ stream: process.stdout });

  return {
    isStderrTerminal: isStreamTerminal({ stream: process.stderr }),
    isStdinTerminal: isStreamTerminal({ stream: process.stdin }),
    isStdoutTerminal,
    width: readStdoutWidth({ isStdoutTerminal }),
  };
}

/** Opens the real process standard streams, terminal key reader, and exit handle. */
export function openProcessStreams(): ProcessStreams {
  return {
    error: { write: writeToStderr },
    exit: exitWithCode,
    keys: createStdinKeyReader(),
    out: { write: writeToStdout },
    terminals: readCurrentTerminals(),
  };
}
