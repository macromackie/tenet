import { Effect, Schema } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import { GraphParseError, graphError } from "../syntax/errors.ts";
import { parser, languageOf, ImportFacts } from "../resolution/parser.ts";
import { memo, type ParseCache } from "../resolution/parse-cache.ts";
import { resolutionSchema } from "../resolution/file-queries.ts";
import { grammar } from "../resolution/summaries.ts";
import { ModuleSummary, restoreModule, summarize } from "./module-summary.ts";

export type ImpactParser = ReturnType<typeof impactParser>;

const ModuleInput = Schema.Struct({
  ...resolutionSchema(Schema.NullOr(ImportFacts)).fields,
  impact: ModuleSummary,
});

export function impactParser(view: Snapshot, cache: ParseCache) {
  const parse = parser(view, cache);
  const { local } = parse;
  // Imports and caller facts come from the same parse. Keep one sealed record
  // and build maps only for modules reached by the impact traversal.
  const compute = Effect.fnUntraced(function* (path: string) {
    const imports = yield* parse.importSyntax(path).pipe(Effect.mapError(graphError));
    const impact = yield* Effect.try({
      try: () => summarize(path, imports.syntax?.parsed ?? null),
      catch: (cause) => new GraphParseError({ message: path, cause }),
    });
    const { value, gaps, issues = [] } = imports;
    return { value, gaps, issues, warnings: [], impact };
  });
  const moduleInput = memo((path) =>
    local ? local("importSyntax", path, ModuleInput, compute(path)) : compute(path),
  );
  function key(path: string) {
    const entry = view.projectedFile(path);
    return JSON.stringify([...grammar(path, "typescript").inputs, entry?.mode, entry?.hash]);
  }
  const load = Effect.fnUntraced(function* (path: string) {
    if (languageOf(path) !== "typescript") return null;
    return restoreModule((yield* moduleInput(path)).impact);
  });
  const moduleFacts = memo(load, cache.models, key);
  return Object.assign(parse, { moduleFacts, moduleInput });
}
