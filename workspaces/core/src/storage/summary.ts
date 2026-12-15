import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { RunSummary, summarize, type Sealed } from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { decode, encode } from "./errors.ts";
import { directory, entry, readText, replaceFile, RunId } from "./files.ts";
import { exists, transaction } from "./sqlite.ts";

const Summary = Schema.Struct({
  ...RunSummary.fields,
  run: RunId,
  repository: Schema.optionalKey(K.Json),
});
const Document = Schema.fromJsonString(Schema.Struct({ summary: Summary, checksum: K.Digest }));
export type Latest = typeof Summary.Type;

export const latestSummary = Effect.fnUntraced(
  function* (base: string, overlay = false) {
    if (!(yield* directory(base))) return null;
    const file = join(base, summaryFile(overlay));
    if (!(yield* entry(file))?.isFile()) return null;
    const { summary, checksum } = yield* decode(Document, yield* readText(file));
    if (Boolean(summary.overlay) !== overlay) return null;
    if (K.fingerprint(summary) !== checksum || !Schema.is(RunSummary)(summary)) return null;
    if (
      !(yield* directory(join(base, "runs"))) ||
      !(yield* directory(join(base, "runs", summary.run)))
    )
      return null;
    return summary;
  },
  Effect.catch(() => Effect.succeed(null)),
);

export function summaryFile(overlay: boolean) {
  return overlay ? "latest-overlay-summary" : "latest-summary";
}

export function publishSummary(db: Database, base: string, run: Sealed, repository?: K.Json) {
  return transaction(
    db,
    Effect.gen(function* () {
      const data = summarize(run);
      const latest = "SELECT 1 FROM summary_heads WHERE run=?";
      if (!(yield* exists(db, latest, data.run))) return;
      const summary = repository === undefined ? data : { ...data, repository };
      const bytes = yield* encode(Document, { summary, checksum: K.fingerprint(summary) });
      yield* replaceFile(join(base, summaryFile(!!data.overlay)), bytes);
    }),
  );
}
