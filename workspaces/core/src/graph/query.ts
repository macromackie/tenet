import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import * as D from "./decode.ts";
import { graphError, type ReadError } from "./errors.ts";
import type { Resolution, Lookup } from "./index.ts";

function freeze(value: K.Json) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

// The runtime revalidates even in-memory hits. Only reuse objects frozen by this codec.
function output<T extends K.Json>(value: Schema.Codec<T>) {
  const decode = K.decodeSchema(
    Schema.Struct({
      value,
      gaps: Schema.Array(D.Text),
      issues: Schema.optionalKey(Schema.Array(D.GraphIssue)),
      warnings: Schema.optionalKey(Schema.Array(D.GraphWarning)),
    }),
  );
  const known = new WeakSet<object>();
  function cached(raw: unknown): raw is Resolution<T> {
    return typeof raw === "object" && raw !== null && known.has(raw);
  }
  return (raw: unknown) => {
    if (cached(raw)) return Effect.succeed(raw);
    return Effect.map(decode(raw), (result) => {
      freeze(result);
      known.add(result);
      return result;
    });
  };
}

export function register<T extends K.Json>(
  rt: K.QueryRuntime,
  name: string,
  input: Lookup<T>["input"],
  schema: Schema.Codec<T>,
  evaluate: (read: K.Reader, key: string) => Effect.fn.Return<Resolution<T>, ReadError>,
) {
  const run = Effect.fnUntraced(evaluate);
  const query: Lookup<T> = {
    name: "graph." + name,
    version: 10,
    kind: "derived",
    incremental: true,
    input,
    output: output(schema),
    evaluate: Effect.fn(`tenet.graph.${name}`)(function* (read: K.Reader, key: string) {
      return yield* run(read, key).pipe(Effect.mapError(graphError));
    }),
  };
  return rt.register(query).pipe(Effect.as(Object.freeze(query)), Effect.mapError(graphError));
}
