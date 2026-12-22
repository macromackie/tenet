import { Effect } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import { ContractParseError, invalid } from "./errors.ts";

export const source = Effect.fn("tenet.contracts.source")(function* (
  snapshot: Snapshot,
  path: string,
) {
  const entry = snapshot.file(path);
  if (!entry || entry.mode === "symlink")
    return yield* Object.assign(invalid(`Expected regular policy file ${path}`), { path });
  const bytes = yield* snapshot.bytes(entry.hash);
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => new ContractParseError({ path, message: "Invalid UTF-8 in " + path, cause }),
  });
});
