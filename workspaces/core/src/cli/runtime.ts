import { Effect } from "effect";
import type { Action, Services } from "./definitions.ts";
import { ioError } from "./io.ts";
import { commandSpan, observability } from "./observability.ts";

type Command = Exclude<Action, { cmd: "help" | "version" }>;

function load<A>(module: () => Promise<A>) {
  return Effect.tryPromise({ try: module, catch: ioError });
}

const run = Effect.fnUntraced(function* (action: Command, services: Services) {
  switch (action.cmd) {
    case "check": {
      const { check } = yield* load(() => import("./check.ts"));
      return yield* check(action, services);
    }
    case "status": {
      const { status } = yield* load(() => import("./status.ts"));
      return yield* status(action).pipe(commandSpan("status"));
    }
    case "sync": {
      const { sync } = yield* load(() => import("./sync.ts"));
      return yield* sync(action).pipe(commandSpan("sync"));
    }
    case "ask": {
      const { ask } = yield* load(() => import("./ask.ts"));
      return yield* ask(action, services).pipe(commandSpan("ask"));
    }
  }
});

export function dispatch(action: Command, version: string, services: Services) {
  if (
    action.cmd === "status" &&
    "path" in action &&
    action.path === null &&
    !process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()
  ) {
    return load(() => import("./status.ts")).pipe(
      Effect.flatMap(({ status }) => status(action)),
      Effect.scoped,
      Effect.mapError(ioError),
    );
  }
  return run(action, services).pipe(
    Effect.scoped,
    Effect.provide(observability(version)),
    Effect.mapError(ioError),
  );
}
