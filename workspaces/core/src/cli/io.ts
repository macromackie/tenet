import { Context, Data, Effect, Layer } from "effect";
import type { IO } from "./definitions.ts";

export class CliUsageError extends Data.TaggedError("CliUsageError")<{ message: string }> {}
export class CliIoError extends Data.TaggedError("CliIoError")<{
  message: string;
  cause?: unknown;
}> {}
export type CliError = CliUsageError | CliIoError;

export function ioError(cause: unknown) {
  return new CliIoError({ message: cause instanceof Error ? cause.message : String(cause), cause });
}

export function usage(message: string) {
  return new CliUsageError({ message });
}

export function write(output: IO["out"], text: string) {
  return Effect.try({ try: () => output(text), catch: ioError });
}

function terminal(io: IO) {
  return {
    cwd: Effect.try({ try: io.cwd, catch: ioError }),
    out: (text: string) => write(io.out, text),
    err: (text: string) => write(io.err, text),
  };
}

export class CliIO extends Context.Service<CliIO, ReturnType<typeof terminal>>()("tenet/cli/IO") {}
export function ioLayer(io: IO) {
  return Layer.succeed(CliIO, terminal(io));
}
