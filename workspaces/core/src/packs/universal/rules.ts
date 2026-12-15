import type { LocalMetrics } from "../../graph/index.ts";
import { Effect } from "effect";
import { fileSize, functionSize } from "./ceiling.ts";
import { productionFiles } from "./production.ts";
import { type Inspection } from "../inspection.ts";

export { fileSize, functionSize };

export const components = Effect.fn("tenet.packs.components")(function* (check: Inspection) {
  const { read, graph } = check.ctx;
  const groups = check.resolved(yield* read.get(graph.runtimeComponents, "."));
  const group = groups.find(
    (paths) => paths[0] === check.path && JSON.stringify(paths) === check.item.subject,
  );
  if (!group) {
    check.gaps.add("Missing component for " + check.path);
    return;
  }
  check.support.members = group;
  cycle(check, check.path, group);
});

export function cycle(check: Inspection, path: string, group: readonly string[]) {
  check.fail(
    path,
    "Runtime import cycle involving " + group.join(", "),
    "The files depend on each other.",
  );
}

export const fileCeiling = Effect.fn("tenet.packs.fileCeiling")(function* (check: Inspection) {
  const { path } = check;
  if (check.declared(path) || !(yield* productionFiles(check, [path])).length) return;
  const text = yield* check.text(path);
  if (text === null) return void check.gaps.add("Unreadable source " + path);
  const lines = text.split(/\r\n?|\n/u);
  fileSize(check, path, Math.max(1, lines.length - Number(lines.at(-1) === "")));
});

function measurements(file: LocalMetrics) {
  const byLocation = new Map<string, LocalMetrics["complexity"][number]>();
  for (const score of file.complexity) {
    const key = score.line + ":" + score.name;
    if (!byLocation.has(key)) byLocation.set(key, score);
  }
  return new Map(
    file.symbols.map((symbol) => {
      const score = byLocation.get(symbol.line + ":" + symbol.name);
      return [symbol.id, { symbol, score }];
    }),
  );
}

const indexes = new WeakMap<LocalMetrics, ReturnType<typeof measurements>>();

export const functionCeiling = Effect.fn("tenet.packs.functionCeiling")(function* (
  check: Inspection,
) {
  const {
    path,
    ctx: { read, graph },
  } = check;
  if (check.declared(path) || !(yield* productionFiles(check, [path])).length) return;
  const result = yield* read.get(graph.metrics, path);
  const file = check.resolved(result);
  if (!file || result.gaps.length) return;
  const row = indexes.getOrInsertComputed(file, measurements).get(check.item.subject);
  if (!row) return void check.gaps.add("Missing symbol " + check.item.subject);
  functionSize(check, row.symbol, row.score);
});
