import { Effect } from "effect";
import type { QueryRuntime, Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { ContractParseError, invalid } from "./errors.ts";

export function reader(read: Reader | QueryRuntime): Reader {
  if ("get" in read) return read;
  return { get: (query, input) => Effect.map(read.run(query, input), (trace) => trace.value) };
}

export const source = Effect.fn("tenet.contracts.source")(function* (
  snapshot: Snapshot,
  read: Reader | QueryRuntime,
  path: string,
) {
  const entry = yield* reader(read).get(snapshot.file, path);
  if (!entry || entry.mode === "symlink")
    return yield* Object.assign(invalid(`Expected regular policy file ${path}`), { path });
  const bytes = yield* snapshot.bytes(entry.hash);
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: (cause) => new ContractParseError({ path, message: "Invalid UTF-8 in " + path, cause }),
  });
});
