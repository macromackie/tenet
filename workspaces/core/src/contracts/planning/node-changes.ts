import { Effect, Schema } from "effect";
import { nodeMetadata } from "../../graph/index.ts";
import type { View, Project } from "../policy/project-view.ts";
import type { ConfigurationImpact } from "./plan-schema.ts";

type Kind = ConfigurationImpact["kind"];
export type Delta = { kind: Kind; reason: string; names?: Set<string> };
const record = Schema.is(Schema.Record(Schema.String, Schema.Json));

const nodeData = Effect.fnUntraced(function* ({ view, path }: { view: View; path: string }) {
  if (!view.snapshot.file(path)) return;
  return (yield* nodeMetadata({ path, graph: view.graph }))?.data;
});
type Table = NonNullable<Effect.Success<ReturnType<typeof nodeData>>>;
function changed({ before, after }: { before: Table; after: Table }) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}

function dependencyDelta({
  before = {},
  after = {},
  key,
}: {
  before: Table[string] | undefined;
  after: Table[string] | undefined;
  key: string;
}): Delta {
  if (!record(before) || !record(after)) return { kind: "unresolved", reason: "Invalid " + key };
  const names = new Set(changed({ before, after }));
  return { kind: "dependency", reason: key + ": " + [...names].join(", "), names };
}
function manifestDelta({ before, after }: { before: Table; after: Table }) {
  const result: Delta[] = [];
  for (const key of changed({ before, after })) {
    const old = before[key],
      next = after[key];
    if (key === "version" && typeof old === "string" && typeof next === "string")
      result.push({ kind: "version", reason: "Package version changed" });
    else if (/^(name|private|type|workspaces)$/u.test(key))
      result.push({ kind: "identity", reason: key });
    else if (/^(exports|main|module|types|bin|imports|typesVersions)$/u.test(key))
      result.push({ kind: "entry-point", reason: key });
    else if (/^(?:devD|peerD|optionalD|d)ependencies$/u.test(key))
      result.push(dependencyDelta({ before: old, after: next, key }));
    else if (key === "scripts") result.push({ kind: "verification", reason: key });
    else result.push({ kind: "unresolved", reason: "Unclassified manifest field " + key });
  }
  return result;
}

function lockDelta({ before, after }: { before: Table; after: Table }): Delta[] {
  const result: Delta[] = [];
  for (const key of changed({ before, after })) {
    const old = before[key],
      next = after[key];
    if (!record(old) || !record(next)) return [];
    const names = changed({ before: old, after: next });
    if (key === "workspaces") {
      for (const name of names) {
        const before = old[name];
        const after = next[name];
        if (!record(before) || !record(after)) return [];
        result.push(...manifestDelta({ before, after }));
      }
    } else if (key === "packages") {
      const affected = new Set(names.map(dependencyName));
      for (const packages of [old, next]) expandDependencies({ packages, affected });
      result.push({ kind: "dependency", reason: "Resolved " + names.join(", "), names: affected });
    } else return [];
  }
  return result;
}

function dependencyName(key: string) {
  return /(?:^|\/)(@[^/]+\/[^/]+|[^/]+)$/u.exec(key)?.[1] ?? key;
}
function expandDependencies({ packages, affected }: { packages: Table; affected: Set<string> }) {
  const parents = new Map<string, string[]>();
  for (const [name, entry] of Object.entries(packages)) {
    const data: unknown = Array.isArray(entry) ? entry[2] : undefined;
    if (!record(data)) continue;
    for (const [, table] of Object.entries(data).filter(([kind]) => /dependencies$/iu.test(kind))) {
      if (!record(table)) continue;
      for (const dep of Object.keys(table)) parents.getOrInsert(dep, []).push(dependencyName(name));
    }
  }
  for (const dep of affected) for (const parent of parents.get(dep) ?? []) affected.add(parent);
}

export const nodeChanges = Effect.fnUntraced(function* ({
  project,
  path,
}: {
  project: Project;
  path: string;
}) {
  const before = yield* nodeData({ view: project.base, path });
  const after = yield* nodeData({ view: project.head, path });
  if (before && after) {
    const changes = path.endsWith("bun.lock")
      ? lockDelta({ before, after })
      : manifestDelta({ before, after });
    if (changes.length) return changes;
    if (!changed({ before, after }).length) return [];
  }
  return [
    { kind: "unresolved", reason: "Added, removed or unrecognized package inputs" } satisfies Delta,
  ];
});
