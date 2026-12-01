/** The event writer: the only code that writes to the worker's standard output. */
import type { Writable } from 'node:stream';
import { Effect, Result } from 'effect';
import { type DoneEvent, type Emit, type Event, encodeEvent } from '../protocol/index.mts';
import { EventRefused } from './event-refused.mts';

/** Whether every event line reached the output. */
export type Delivery = { readonly isDelivered: boolean };

/** Input of `EventWriter.finish`. */
type FinishInput = { readonly done: DoneEvent };

/** Writes events in order, one JSON line each. */
export type EventWriter = {
  /** Validates and writes one event. Refuses `done`. Does nothing once the job has ended. */
  readonly emit: Emit;
  /** Writes the one `done` event and resolves once it and every line before it are flushed. */
  readonly finish: (input: FinishInput) => Promise<Delivery>;
};

/** Input of `openEventWriter`. */
type OpenEventWriterInput = { readonly output: Writable };

/** Input of `renderLine`. */
type RenderLineInput = { readonly event: Event };

/** Input of `writeFlushed`. */
type WriteFlushedInput = { readonly line: string; readonly output: Writable };

/** Validates an event and renders it as one JSON line. */
function renderLine({ event }: RenderLineInput): string {
  const encoded = encodeEvent(event);

  if (Result.isFailure(encoded)) {
    throw new EventRefused({ message: `the job emitted an invalid event: ${encoded.failure.message}` });
  }

  const text = JSON.stringify(encoded.success);

  return `${text}\n`;
}

/** Writes a line and resolves after the stream has flushed it and every line before it. */
async function writeFlushed({ line, output }: WriteFlushedInput): Promise<Delivery> {
  const flushed = Effect.callback<Delivery>((resume) => {
    output.write(line, (error) => {
      const delivered = Effect.succeed({ isDelivered: error === null || error === undefined });

      resume(delivered);
    });
  });

  return await Effect.runPromise(flushed);
}

/**
 * Opens the event writer on an output stream. The stream keeps the lines in order and buffers them while the reader
 * is slow; `finish` waits until that buffer has drained, so the process never exits with an event unwritten.
 */
export function openEventWriter({ output }: OpenEventWriterInput): EventWriter {
  let hasEnded = false;

  // A reader that went away shows as a failed write in `finish`, so the stream's error needs no other handling.
  output.on('error', () => {
    hasEnded = true;
  });

  function emit(event: Event): void {
    if (hasEnded) {
      return;
    }

    if (event.event === 'done') {
      throw new EventRefused({ message: 'a handler returns its result, and the dispatcher writes done' });
    }

    const line = renderLine({ event });

    output.write(line);
  }

  async function finish({ done }: FinishInput): Promise<Delivery> {
    const line = renderLine({ event: done });

    hasEnded = true;

    return await writeFlushed({ line, output });
  }

  return { emit, finish };
}
