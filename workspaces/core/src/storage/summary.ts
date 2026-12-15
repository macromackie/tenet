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
  function* (base: string) {
    if (!(yield* directory(base))) return null;
    const file = join(base, "latest-summary");
    if (!(yield* entry(file))?.isFile()) return null;
    const { summary, checksum } = yield* decode(Document, yield* readText(file));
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

export function publishSummary(db: Database, base: string, run: Sealed, repository?: K.Json) {
  return transaction(
    db,
    Effect.gen(function* () {
      const latest = "SELECT 1 FROM runs WHERE seq=(SELECT max(seq) FROM runs) AND id=?";
      if (!(yield* exists(db, latest, run.report.run))) return;
      const data = summarize(run);
      const summary = repository === undefined ? data : { ...data, repository };
      const bytes = yield* encode(Document, { summary, checksum: K.fingerprint(summary) });
      yield* replaceFile(join(base, "latest-summary"), bytes);
    }),
  );
}
