import { Data, Effect } from "effect";

export class WebBuildError extends Data.TaggedError("WebBuildError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export function failure(operation: string) {
  return (cause: unknown) =>
    new WebBuildError({ message: `${operation}: ${String(cause)}`, cause });
}

export function attempt<A>(operation: string, run: () => A): Effect.Effect<A, WebBuildError> {
  return Effect.try({ try: run, catch: failure(operation) });
}

export function expectThat(condition: boolean, message: string) {
  return condition ? Effect.void : Effect.fail(new WebBuildError({ message }));
}
