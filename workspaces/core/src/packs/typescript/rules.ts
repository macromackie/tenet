import { Effect, Schema } from "effect";
import type { ImportEdge } from "../../graph/index.ts";
import { type Inspection, under } from "../inspection.ts";

const isObject = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

export const configProblems = Effect.fnUntraced(function* (text: string | null) {
  if (text === null) return ["Missing tsconfig.json"];
  const data = yield* Effect.try((): unknown => Bun.JSONC.parse(text)).pipe(
    Effect.orElseSucceed(() => null),
  );
  if (!isObject(data)) return ["Invalid tsconfig.json"];
  const options = "compilerOptions" in data ? data.compilerOptions : {};
  if (!isObject(options)) return ["Invalid compilerOptions"];
  return flags(options, "extends" in data);
});

function flags(options: object, inherited: boolean) {
  const problems: string[] = [];
  const values: Record<string, unknown> = {
    strict: "strict" in options ? options.strict : undefined,
    noUncheckedIndexedAccess:
      "noUncheckedIndexedAccess" in options ? options.noUncheckedIndexedAccess : undefined,
  };
  for (const [key, value] of Object.entries(values)) {
    if (inherited && !Object.hasOwn(options, key))
      problems.push("Unverified inherited option " + key);
    else if (value !== true) problems.push("Enable " + key);
  }
  return problems;
}

export function* configPaths(root: string) {
  const parts = root === "." ? [] : root.split("/");
  while (true) {
    yield under(parts.join("/"), "tsconfig.json");
    if (!parts.pop()) break;
  }
}

export const strictConfig = Effect.fn("tenet.packs.strictConfig")(function* (check: Inspection) {
  const { read, snapshot } = check.ctx;
  if (/(?:^|\/)(?:Cargo|pyproject)\.toml$/u.test(check.item.subject)) return;
  let path = under(check.path, "tsconfig.json");
  for (const candidate of configPaths(check.path)) {
    if (yield* read.get(snapshot.exists, candidate)) {
      path = candidate;
      break;
    }
  }
  check.support.config = path;
  for (const problem of yield* configProblems(yield* check.text(path))) {
    if (problem.startsWith("Unverified")) check.gaps.add(path + ": " + problem);
    else check.fail(path, problem + " in " + path, "Unchecked values can bypass the type checker.");
  }
});

const risk = "Consumers could depend on implementation details.";

export const explicitExports = Effect.fn("tenet.packs.explicitExports")(function* (
  check: Inspection,
) {
  const {
    path,
    ctx: { read, graph },
  } = check;
  if (!/\.(?:[cm]?ts|tsx)$/u.test(path)) return;
  const facts = check.resolved(yield* read.get(graph.facts, path));
  if (!facts) return;
  const owner = check.resolved(yield* read.get(graph.owner, path));
  const entry = owner?.entries.includes(path) || /(?:^|\/)index\.[cm]?tsx?$/u.test(path);
  const exports = facts.imports.filter((edge) => edge.kind === "reexport");

  if (entry && !exports.length && !facts.symbols.some((s) => s.exported))
    check.fail(path, "Entry point has no named exports", risk);
  if (!exports.length) return;
  return yield* wildcards(check, exports, entry);
});

const wildcards = Effect.fn("tenet.packs.wildcards")(function* (
  check: Inspection,
  exports: ImportEdge[],
  entry: boolean,
) {
  const { path } = check;
  const lines = (yield* check.text(path))?.split(/\r?\n/u);
  if (!lines) return;
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  for (const edge of exports) {
    if (!entry && edge.to?.startsWith(dir) && edge.specifier.startsWith("./")) continue;
    const statement = lines
      .slice(edge.line - 1)
      .join("\n")
      .slice(edge.column - 1);
    if (/^export\s*(?:type\s*)?\*/u.test(statement.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, " ")))
      check.fail(edge, "Wildcard export from " + edge.specifier, risk);
  }
});
