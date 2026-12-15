import { Effect } from "effect";
import type { Graph, PackageNode } from "../graph/index.ts";
import type { Reader } from "../kernel/index.ts";
import { structured } from "./topology-source.ts";
import { markdown } from "./markdown.ts";
import { type Contract, Topology, type TopologyNode } from "./policy.ts";
import { ordered, projectionError } from "./projection.ts";
import { decode, Relative } from "./validate.ts";

type Document = Pick<Contract, "root" | "governs" | "topology"> & {
  clauses: readonly { text: string }[];
};
type Package = Pick<PackageNode, "id" | "root">;
type Table = {
  kind: Topology["kind"];
  contract: Document;
  fields: string[];
  lines: string[];
  under: string;
};

function cells(line: string) {
  return line
    .replace(/^\||\|$/gu, "")
    .replaceAll("`", "")
    .split("|")
    .map((value) => value.trim());
}

function header(line: string) {
  const fields = cells(line).map((cell) =>
    cell
      .toLowerCase()
      .replace(/^(?:allowed (?:direct )?dependencies|may depend on)$/u, "dependencies"),
  );
  if (!fields.includes("dependencies")) return;
  if (fields.includes("package")) return { kind: "packages" as const, fields };
  if (fields.includes("module")) return { kind: "modules" as const, fields };
  return;
}

function* tables(contracts: readonly Document[]) {
  for (const contract of contracts) {
    for (const { text } of contract.clauses) {
      const lines = [...markdown(text)].map(({ code, line }) => (code ? "" : line.trim()));
      let under = "";
      for (const [i, line] of lines.entries()) {
        under = /\bunder\s+`([^`]+)`/iu.exec(line)?.[1] ?? under;
        if (!line.startsWith("|")) continue;
        const columns = header(line);
        if (columns) yield { ...columns, contract, lines: lines.slice(i + 1), under };
      }
    }
  }
}

function list(value: string) {
  if (/^(?:none|[-–—])$/iu.test(value)) return [];
  return value.split(/\s*(?:,|;|<br\s*\/?>)\s*/iu);
}

function scoped(scope: string, path: string) {
  if (!scope || path.startsWith(scope + "/") || path === scope) return path;
  return path === "." ? scope : scope + "/" + path;
}

function governedRoots(contract: Document) {
  const roots = new Set<string>();
  for (const pattern of contract.governs) {
    const parts = pattern.split("/");
    const index = parts.findIndex((part) => /[*?[{]/u.test(part));
    if (index === 0) continue;
    const prefix = parts.slice(0, index).join("/");
    if (prefix) roots.add(scoped(contract.root, prefix));
  }
  if (!roots.size) roots.add(contract.root || ".");
  return [...roots];
}

const rowRoots = Effect.fnUntraced(function* (
  table: Table,
  name: string,
  explicit: string,
  packages: readonly Package[],
) {
  const { contract, kind, under } = table;
  const path = explicit || (kind === "modules" && under);
  if (path) {
    const relative = path === "." ? "." : yield* decode(Relative, path);
    return [scoped(contract.root, relative)];
  }
  if (kind === "packages") {
    const matches = packages.filter(
      (pkg) =>
        pkg.id === name &&
        (!contract.root || pkg.root === contract.root || pkg.root.startsWith(contract.root + "/")),
    );
    if (matches.length) return matches.map((pkg) => pkg.root);
    if (!name.startsWith("@") && name.includes("/"))
      return [scoped(contract.root, yield* decode(Relative, name))];
  }
  return governedRoots(contract);
});

function nodeFields(
  name: string,
  field: (key: string) => string,
  roots: readonly string[],
): TopologyNode {
  const node: { -readonly [K in keyof TopologyNode]: TopologyNode[K] } = {
    name,
    allowed: list(field("dependencies")),
  };
  if (roots.length === 1 && roots[0]) node.root = roots[0];
  if (field("lane")) node.lane = field("lane");
  if (field("layer")) node.layer = field("layer");
  if (field("allowed consumers")) node.allowedConsumers = list(field("allowed consumers"));
  return node;
}

const row = Effect.fnUntraced(function* (table: Table, line: string, packages: readonly Package[]) {
  const values = cells(line);
  const field = (key: string) => values[table.fields.indexOf(key)] ?? "";
  const name = field(table.kind === "modules" ? "module" : "package");
  if (values.length !== table.fields.length || !name || !field("dependencies"))
    return yield* projectionError("Invalid dependency row " + line);
  if (table.kind === "modules" && !/^[\w-]+$/u.test(name))
    return yield* projectionError("Invalid module " + name);
  const roots = yield* rowRoots(table, name, field("root"), packages);
  return { node: nodeFields(name, field, roots), roots };
});

const rows = Effect.fnUntraced(function* (table: Table, packages: readonly Package[]) {
  const [separator = "", ...lines] = table.lines;
  const markers = cells(separator);
  if (
    markers.length !== table.fields.length ||
    markers.some((value) => !/^:?-{3,}:?$/u.test(value)) ||
    new Set(table.fields).size !== table.fields.length
  )
    return yield* projectionError("Invalid dependency table separator or columns");
  const result = [];
  for (const line of lines) {
    if (!line.startsWith("|")) break;
    result.push(yield* row(table, line, packages));
  }
  if (!result.length) return yield* projectionError("Empty dependency table");
  return result;
});

const packageNames = Effect.fnUntraced(function* (nodes: readonly TopologyNode[]) {
  const names = new Set(nodes.map((node) => node.name));
  const aliases = new Map<string, string | null>();
  for (const name of names) {
    const short = name.slice(name.lastIndexOf("/") + 1);
    aliases.set(short, aliases.has(short) ? null : name);
  }
  function resolve(label: string) {
    const name = label.replace(/\s+\([^()]+\)$/u, "");
    if (names.has(name)) return name;
    return aliases.get(name) ?? label;
  }
  const result: TopologyNode[] = [];
  for (const node of nodes) {
    for (const label of [...node.allowed, ...(node.allowedConsumers ?? [])]) {
      if (/^(?:and|or)\s+|\s+(?:only )?in development\b/iu.test(label))
        return yield* projectionError(
          "Unsupported dependency expression in " + node.name + ": " + label,
        );
      if (/\s+\([^()]+\)$/u.test(label) && resolve(label) === label)
        return yield* projectionError(
          "Expected a unique qualified package in " + node.name + ": " + label,
        );
    }
    const allowed = node.allowed.map(resolve);
    if (node.allowedConsumers)
      result.push({ ...node, allowed, allowedConsumers: node.allowedConsumers.map(resolve) });
    else result.push({ ...node, allowed });
  }
  return result;
});

const collect = Effect.fnUntraced(function* (
  declarations: readonly Table[],
  packages: readonly Package[],
) {
  const kind = declarations[0]?.kind ?? "modules";
  const roots = new Set<string>();
  const declared = new Map<string, TopologyNode>();
  for (const table of declarations) {
    if (table.kind !== kind) return yield* projectionError("Mixed module and package tables");
    for (const entry of yield* rows(table, packages)) {
      const { name } = entry.node;
      if (declared.has(name)) return yield* projectionError("Duplicate topology node " + name);
      declared.set(name, entry.node);
      for (const path of entry.roots) roots.add(path);
    }
  }
  return { kind, roots, declared };
});

const assemble = Effect.fnUntraced(function* (
  declarations: readonly Table[],
  packages: readonly Package[],
) {
  const { kind, roots, declared } = yield* collect(declarations, packages);
  const values = [...declared.values()];
  const nodes = kind === "packages" ? yield* packageNames(values) : values;
  const edges = new Map<string, readonly string[]>();
  for (const { name, allowed } of nodes) {
    if (new Set(allowed).size !== allowed.length)
      return yield* projectionError("Duplicate dependency in " + name);
    edges.set(
      name,
      kind === "packages" ? allowed.filter((target) => declared.has(target)) : allowed,
    );
  }
  yield* ordered(edges, kind);
  return yield* decode(Topology, {
    declared: declarations.length > 0,
    kind,
    roots: [...roots],
    nodes,
    root: roots.values().next().value ?? ".",
    edges: Object.fromEntries(edges),
  });
});

export const parseTopology = Effect.fn("tenet.contracts.parseTopology")(function* (
  contracts: readonly Document[],
  packages: readonly Package[] = [],
) {
  return yield* assemble([...tables(contracts)], packages);
});

/** Legacy consumers see the first root. Use this query when a single root is required. */
export function topologyRoot(topology: Topology | null) {
  return topology?.roots.length === 1 ? topology.root : null;
}

export const topology = Effect.fn("tenet.contracts.topology")(function* (
  contracts: readonly Document[],
  read: Reader,
  graph?: Graph,
) {
  const declarations = [...tables(contracts)];
  const sources = contracts.filter((c) => c.topology);
  if (sources.length) {
    if (declarations.length)
      return yield* projectionError("Conflicting Markdown and structured topology declarations");
    if (!graph) return yield* projectionError("Missing graph for structured topology");
    return yield* structured(sources, read, graph, (yield* read.get(graph.packages, ".")).value);
  }
  if (!declarations.length) return null;
  const packages =
    graph && declarations[0]?.kind === "packages"
      ? (yield* read.get(graph.packages, ".")).value
      : [];
  return yield* assemble(declarations, packages);
});
