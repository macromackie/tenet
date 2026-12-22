import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { PackageNode } from "../../graph/index.ts";
import { Path } from "../../snapshot/index.ts";
import { PackageBoundary, type TopologyNode } from "./policy-schema.ts";
import { ordered, projectionError } from "./projection.ts";
import { decode, Text } from "./policy-values.ts";

const Pattern = Text.check(
  Schema.makeFilter(
    (p) =>
      !p.startsWith("!") &&
      !/^[A-Za-z]:|[\\\p{Cc}]/u.test(p) &&
      !p.split("/").some((s) => !s || s === "." || s === "..") &&
      p === p.trim() &&
      !/[[\]{}]/u.test(p),
  ),
);
const Permission = Schema.Struct({ manifest: Path, testOnly: Schema.Boolean });
const Declaration = Schema.Struct({
  name: Text,
  manager: PackageBoundary.fields.manager,
  manifest: Path,
  ownership: Text,
  dependencies: Schema.Array(Permission),
  testSources: Schema.Array(Pattern).check(Schema.isUnique()),
  testSupport: Schema.Boolean,
  tsconfig: Schema.Union([Schema.Literal(""), Path]),
  builtins: Schema.Array(Text).check(Schema.isUnique()),
});
type Declaration = typeof Declaration.Type;
const Exclusions = Schema.Array(Schema.Struct({ pattern: Pattern, reason: Text }));
const Document = Schema.Struct({
  packages: Schema.Union([Schema.Array(Declaration), Schema.Record(Path, Declaration)]),
  exclusions: Schema.optionalKey(Exclusions),
});

function key(row: Declaration, root: string) {
  return row.manager + ":" + posix.join(root, row.manifest);
}

const declarations = Effect.fnUntraced(function* (doc: typeof Document.Type, path: string) {
  const rows = new Map<string, Declaration>();
  const excluded = doc.exclusions ?? [];
  if (new Set(excluded.map((e) => e.pattern)).size !== excluded.length)
    return yield* projectionError("Duplicate boundary exclusion", path);
  const patterns = excluded.map((e) => new Bun.Glob(e.pattern));
  for (const [label, row] of Object.entries(doc.packages)) {
    if (!Array.isArray(doc.packages) && label !== row.manifest)
      return yield* projectionError("Mismatched manifest key " + label, path);
    if (rows.has(row.manifest) || patterns.some((p) => p.match(row.manifest)))
      return yield* projectionError("Overlapping package declaration " + row.manifest, path);
    rows.set(row.manifest, row);
  }
  if (!rows.size) return yield* projectionError("Empty package boundaries", path);
  return rows;
});

const permissions = Effect.fnUntraced(function* (
  row: Declaration,
  rows: ReadonlyMap<string, Declaration>,
  root: string,
  path: string,
) {
  const allowed: string[] = [];
  const testOnly: string[] = [];
  const seen = new Set<string>();
  for (const edge of row.dependencies) {
    const target = rows.get(edge.manifest);
    if (!target || target === row || seen.has(edge.manifest))
      return yield* projectionError(
        "Invalid dependency " + row.manifest + " → " + edge.manifest,
        path,
      );
    seen.add(edge.manifest);
    if (target.testSupport && !edge.testOnly)
      return yield* projectionError("Production permission to test support " + edge.manifest, path);
    (edge.testOnly ? testOnly : allowed).push(key(target, root));
  }
  return { allowed, testOnly };
});
const project = Effect.fnUntraced(function* (
  row: Declaration,
  rows: ReadonlyMap<string, Declaration>,
  root: string,
  path: string,
  packages: readonly PackageNode[],
) {
  const { manager, name, ownership, testSources, testSupport, builtins } = row;
  const manifest = posix.join(root, row.manifest);
  const pkg = packages.find((p) => p.manifest === manifest);
  const ecosystem = manager === "npm" ? "node" : "cargo";
  if (!pkg || pkg.virtual || pkg.ecosystem !== ecosystem || pkg.id !== name)
    return yield* projectionError(
      "Missing or mismatched " + manager + " package " + manifest,
      path,
    );
  const { allowed, testOnly } = yield* permissions(row, rows, root, path);
  const id = key(row, root);
  const tsconfig = row.tsconfig ? posix.join(root, row.tsconfig) : "";
  const boundary = {
    id,
    manager,
    manifest,
    ownership,
    testOnly,
    testSources,
    testSupport,
    tsconfig,
    builtins,
  };
  return { name, root: pkg.root, allowed, boundary } satisfies TopologyNode;
});

export const boundaries = Effect.fnUntraced(function* (
  raw: unknown,
  path: string,
  root: string,
  packages: readonly PackageNode[],
) {
  const document = yield* decode(Document, raw).pipe(
    Effect.mapError((e) => projectionError("Invalid package boundaries: " + e.message, path)),
  );
  const rows = yield* declarations(document, path);
  const edges = new Map<string, readonly string[]>();
  const nodes = [];
  for (const row of rows.values()) {
    const node = yield* project(row, rows, root, path, packages);
    nodes.push(node);
    edges.set(node.boundary.id, node.allowed);
  }
  yield* ordered(edges, "package");
  return { nodes, edges, scope: { root: root || ".", exclusions: document.exclusions ?? [] } };
});
