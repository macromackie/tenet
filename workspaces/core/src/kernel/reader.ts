import { Effect } from "effect";
import type { Dependencies } from "./dependencies.ts";
import type { Json, KernelError, Query, Reader, Trace } from "./index.ts";
import type { Suspend } from "./scheduler.ts";

export type Evaluation<O extends Json> = { trace: Trace<O>; reusable: boolean };

type ReadChild = <I extends Json, O extends Json, E, R>(
  q: Query<I, O, E, R>,
  input: I,
) => Effect.Effect<Evaluation<O>, E | KernelError, R>;

export function createReader(
  suspend: Suspend,
  dependencies: Dependencies,
  read: ReadChild,
): Reader {
  return {
    get(q, input) {
      return suspend(read(q, input)).pipe(
        Effect.onError(() =>
          Effect.sync(() => {
            dependencies.failedRead = true;
          }),
        ),
        Effect.map(({ trace, reusable }) => {
          if (!reusable) dependencies.failedRead = true;
          dependencies.record(trace);
          return trace.value;
        }),
      );
    },
  };
}
