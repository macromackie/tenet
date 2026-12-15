import { Effect } from "effect";
import type { SymbolRef } from "../../graph/index.ts";
import { type Inspection, source } from "../inspection.ts";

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

const excluded =
  /(?:^|\/)(?:__tests__|tests?|generated|__generated__)(?:\/|$)|\.(?:test|spec|generated|gen)\./u;
const sizeRisk = "Oversized units make changes harder to isolate.";

export const fileCeiling = Effect.fn("tenet.packs.fileCeiling")(function* (check: Inspection) {
  const {
    path,
    ctx: { read, graph },
  } = check;
  if (!source.test(path) || excluded.test(path) || check.declared(path)) return;
  const result = yield* read.get(graph.facts, path);
  if (!result.value) {
    check.resolved(result);
    return;
  }
  const { lines } = result.value;
  check.support.lines = lines;
  yield* fileSize(check, path, lines);
});

export const fileSize = Effect.fn("tenet.packs.fileSize")(function* (
  check: Inspection,
  path: string,
  lines: number,
) {
  if (lines <= 300 || excluded.test(path)) return;
  const header = (yield* check.text(path))?.split(/\r?\n/u, 5).join("\n") ?? "";
  if (/^\s*(?:\/\/|\/\*+|\*|#)\s*(?:@generated\b|.*generated.*do not edit)/imu.test(header)) return;
  check.fail(
    { path, line: 301, column: 1 },
    lines + " lines exceed the 300-line file ceiling",
    sizeRisk,
    path,
  );
});

export const functionCeiling = Effect.fn("tenet.packs.functionCeiling")(function* (
  check: Inspection,
) {
  const {
    path,
    ctx: { read, graph },
  } = check;
  if (check.declared(path)) return;
  const facts = check.resolved(yield* read.get(graph.facts, path));
  const symbol = facts?.symbols.find((s) => s.id === check.item.subject);
  if (!symbol) {
    check.gaps.add("Missing symbol " + check.item.subject);
    return;
  }
  check.support.lines = symbol.lines;
  functionSize(check, symbol);
});

export function functionSize(check: Inspection, symbol: SymbolRef) {
  if (symbol.lines <= 50) return;
  if (!["function", "method", "def", "fn"].includes(symbol.shape)) return;
  check.fail(
    symbol,
    symbol.name + " exceeds the 50-line function ceiling at " + symbol.lines + " lines",
    sizeRisk,
    symbol.id,
  );
}
