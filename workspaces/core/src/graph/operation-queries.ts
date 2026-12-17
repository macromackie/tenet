import { Schema } from "effect";
import { type Snapshot } from "../snapshot/index.ts";
import { dataMethod } from "./json.ts";
import * as D from "./decode.ts";
import { type ParseFile } from "./parse.ts";
import { Operations, typescriptOperations } from "./operations.ts";
import { link } from "./link.ts";
import { pythonOperations } from "./python.ts";
import { rustOperations } from "./rust.ts";
import { lookup } from "./cache.ts";
import { type syntaxQueries } from "./metrics.ts";

type LinkedQuery = ReturnType<typeof syntaxQueries>["linked"];

// An exported data check records which re-export inherits an unresolved import.
const Sites = Schema.Struct({
  ...D.Local.fields,
  dataChecks: Schema.Array(
    Schema.Struct({
      path: D.Path,
      name: D.Text,
      gap: D.Text,
      exported: Schema.optionalKey(D.Text),
    }),
  ),
}).check(Schema.makeFilter(Schema.is(D.Local)));

export function operationQueries(view: Snapshot, parse: ParseFile, linked: LinkedQuery) {
  const syntax = lookup(
    "sites",
    Schema.NullOr(Sites),
    function* (path) {
      const { value: file, ...coverage } = yield* linked(path);
      if (!file) return { value: null, ...coverage };
      const parsed = yield* parse(path);
      if (!parsed.value) return { value: null, gaps: parsed.gaps };
      const source = parsed.source.forOperations();
      const log = new Operations(source, file);
      if (parsed.program) typescriptOperations(log, parsed.program);
      else if (file.language === "python") pythonOperations(log);
      else rustOperations(log);
      const { sites, exports } = log;
      const { dataExports, dataChecks } = log.data;
      return {
        value: { file, sites, exports, dataExports, dataChecks, operationGaps: source.gaps },
        ...coverage,
      };
    },
    parse.linked,
  );
  return lookup(
    "operations",
    Schema.NullOr(D.FileOperations),
    function* (path) {
      const { value, ...coverage } = yield* syntax(path);
      if (!value) return { value: null, ...coverage };
      return yield* link(value, coverage, syntax, (file, name) => dataMethod(view, file, name));
    },
    parse.linked,
  );
}
