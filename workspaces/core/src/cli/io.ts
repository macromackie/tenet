import { Data, Effect } from "effect";
import type { IO } from "./definitions.ts";

export class CliUsageError extends Data.TaggedError("CliUsageError")<{ message: string }> {}
class CliIoError extends Data.TaggedError("CliIoError")<{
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
