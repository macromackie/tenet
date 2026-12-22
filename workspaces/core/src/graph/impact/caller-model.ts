import { Effect } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import { analyzeModule, localFlow, type ModuleModel } from "./module-bindings.ts";
import { parser } from "../resolution/parser.ts";
import { memo, type ParseCache } from "../resolution/parse-cache.ts";
import { CallerSummary, restoreCaller } from "../resolution/summaries.ts";

function compact(model: ModuleModel): typeof CallerSummary.Type {
  if (model.opaque) return null;
  const { dependents, effects } = localFlow(model);
  return {
    imports: model.imports,
    typeImports: model.typeImports,
    wildcards: model.wildcardReexports.map((w) => w.specifier),
    exports: [...model.exports.values()].flat().map(({ exported, local, specifier, imported }) => ({
      exported,
      local,
      specifier,
      imported,
    })),
    dependents: [...dependents],
    effects: [...effects],
  };
}

export type ImpactParser = ReturnType<typeof impactParser>;

export function impactParser(view: Snapshot, cache: ParseCache) {
  const parse = parser(view, cache);
  const extract = Effect.fnUntraced(function* (path: string) {
    const file = yield* parse(path);
    if (!file.value || !file.program || file.gaps.length) return null;
    return compact(analyzeModule(path, file.program, "caller"));
  });
  const load = Effect.fnUntraced(function* (path: string) {
    const compute = extract(path);
    const data = yield* parse.local ? parse.local("impact", path, CallerSummary, compute) : compute;
    return restoreCaller(data);
  });
  function key(path: string) {
    const entry = view.projectedFile(path);
    return JSON.stringify([path, entry?.mode, entry?.hash]);
  }
  return Object.assign(parse, { callerModel: memo(load, cache.models, key) });
}
