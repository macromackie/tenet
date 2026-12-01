/** Reading the request line from standard input, and watching for its close. */
import type { Readable } from 'node:stream';
import { Effect, Option } from 'effect';

/** The request line, and a signal that aborts when the input closes. */
type RequestLine = {
  /** Aborts when the input ends or closes, which asks the job to stop. */
  readonly closed: AbortSignal;
  /** The first line of the input. None when the input closed before any text arrived. */
  readonly line: Option.Option<string>;
};

/** Input of `readRequestLine`. */
type ReadRequestLineInput = { readonly input: Readable };

/** Input of `readFirstLine`: the stream, as for `readRequestLine`. */
type ReadFirstLineInput = ReadRequestLineInput;

/** Resolves with the text before the first newline, or with all the text when the input ends without one. */
function readFirstLine({ input }: ReadFirstLineInput): Effect.Effect<Option.Option<string>> {
  return Effect.callback((resume) => {
    let text = '';

    input.on('data', (chunk: string) => {
      const newline = chunk.indexOf('\n');

      if (newline === -1) {
        text += chunk;

        return;
      }

      const head = chunk.slice(0, newline);
      const line = Option.some(`${text}${head}`);
      const found = Effect.succeed(line);

      resume(found);
    });
    input.on('end', () => {
      const line = Option.liftPredicate(text, (value) => value.length > 0);
      const ended = Effect.succeed(line);

      resume(ended);
    });
  });
}

/**
 * Reads the first line of the input as the request, and keeps reading the input after it, so its close is seen.
 * The CLI writes nothing after the request line, and any later text is ignored.
 */
export async function readRequestLine({ input }: ReadRequestLineInput): Promise<RequestLine> {
  const controller = new AbortController();

  input.setEncoding('utf-8');
  input.once('end', () => {
    controller.abort();
  });
  input.once('close', () => {
    controller.abort();
  });

  const reading = readFirstLine({ input });
  const line = await Effect.runPromise(reading);

  return { closed: controller.signal, line };
}
