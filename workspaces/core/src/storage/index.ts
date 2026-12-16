import { Effect, Layer } from "effect";
import { RunStore } from "../check/index.ts";
import { service } from "./runs.ts";
import { open } from "./sqlite.ts";
import { recovery } from "./lease.ts";
import type { Scanner } from "./entries.ts";
export { openHistory, rebuildHistory } from "./history.ts";
export function storageLayer(root: string, scanner?: Scanner) {
  return Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const s = yield* open(root);
      yield* recovery(s);
      return service(s, scanner);
    }),
  );
}
