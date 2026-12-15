import { Effect } from "effect";
import type { Contract } from "./index.ts";
import { Topology } from "./policy.ts";
import { ordered, projectionError } from "./projection.ts";
import { decode } from "./validate.ts";

const row = Effect.fn("tenet.contracts.row")(function* (line: string) {
  const match = /^\|\s*([\w-]+)\s*\|\s*([^|]+?)\s*\|$/u.exec(line.replaceAll("`", ""));
  if (!match?.[1] || !match[2]) return yield* projectionError(`Invalid module-dag row ${line}`);
  const dependencies = match[2] === "none" ? [] : match[2].split(/\s*,\s*/u);
  if (new Set(dependencies).size !== dependencies.length)
    return yield* projectionError(`Duplicate dependency in ${line}`);
  return { name: match[1], dependencies };
});

const table = Effect.fn("tenet.contracts.table")(function* (lines: string[]) {
  const [separator = "", ...rows] = lines;
  if (!/^\|\s*:?-{3,}:?\s*\|\s*:?-{3,}:?\s*\|$/u.test(separator))
    return yield* projectionError("Invalid module-dag table separator");
  const edges = new Map<string, string[]>();
  for (const line of rows) {
    if (!line.startsWith("|")) break;
    const { name, dependencies } = yield* row(line);
    if (edges.has(name)) return yield* projectionError(`Duplicate module ${name}`);
    edges.set(name, dependencies);
  }
  if (!edges.size) return yield* projectionError("Empty module-dag table");
  yield* ordered(edges, "module");
  return Object.fromEntries(edges);
});

export const topology = Effect.fn("tenet.contracts.topology")(function* (
  contracts: readonly Contract[],
) {
  let result: Topology | null = null;
  for (const contract of contracts) {
    const clause = contract.clauses.find((c) => c.id.endsWith("#module-dag"));
    if (!clause) continue;
    const lines = clause.text.split("\n").map((line) => line.trim());
    const header = lines.findIndex((line) =>
      /^\|\s*Module\s*\|\s*Allowed direct dependencies\s*\|$/iu.test(line),
    );
    if (header === -1) continue;
    if (result) return yield* projectionError("Multiple module-dag tables");
    const path = /under\s+`([^`]+)`/u.exec(clause.text)?.[1] ?? "workspaces/core/src";
    result = yield* decode(Topology, { root: path, edges: yield* table(lines.slice(header + 1)) });
  }
  return result;
});
