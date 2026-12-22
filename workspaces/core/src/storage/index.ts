import { Context, Effect, Layer } from "effect";
import { RunStore } from "../check/index.ts";
import { DerivedSummaryStore } from "../snapshot/index.ts";
import { service } from "./runs.ts";
import { summaries } from "./summaries.ts";
import { open } from "./sqlite.ts";
import { recovery } from "./lease.ts";
import type { Scanner } from "./entries.ts";
export type { StatusArchive } from "./status.ts";
export {
  statusHistory,
  type StatusHistory,
  publishedHistory,
  openHistory,
  rebuildHistory,
} from "./history.ts";
export { analysisSummaries } from "./summaries.ts";
export function storageLayer(root: string, scanner?: Scanner, { fresh = false } = {}) {
  return Layer.effectContext(
    Effect.gen(function* () {
      const s = yield* open(root);
      yield* recovery(s);
      const cache = fresh ? undefined : summaries(s);
      const runs = Context.make(RunStore, service(s, scanner, cache));
      return cache ? Context.add(runs, DerivedSummaryStore, cache.store) : runs;
    }),
  );
}
