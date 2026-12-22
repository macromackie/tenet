import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { enforcementClaims } from "./enforcement.ts";
import type { Contract } from "./policy-schema.ts";
import type { View } from "./project-view.ts";
import type { Graph, GraphError } from "../../graph/index.ts";
import { pathsOf } from "./scope-membership.ts";

type Claim = ReturnType<typeof enforcementClaims>[number];
type Verdict = "present" | "absent" | "unknown";

const scriptsSchema = Schema.Struct({
  scripts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
const tasks = Schema.Struct({
  tasks: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});
const yamlRule = Schema.Struct({
  id: Schema.String,
  rule: Schema.Record(Schema.String, Schema.Unknown),
});

const decode = Effect.fnUntraced(function* <A>({
  text,
  path,
  schema,
}: {
  text: string;
  path: string;
  schema: Schema.ConstraintDecoder<A>;
}) {
  return yield* Effect.try(() => {
    if (path.endsWith(".toml")) return Bun.TOML.parse(text);
    if (path.endsWith(".json")) return JSON.parse(text);
    return Bun.YAML.parse(text);
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.orElseSucceed(() => null),
  );
});

const registered = Effect.fnUntraced(function* ({
  view,
  path,
  name,
}: {
  view: View;
  path: string;
  name: string;
}): Effect.fn.Return<Verdict, GraphError> {
  if (!view.snapshot.file(path)) return "absent";
  const { value: text } = yield* view.graph.source(path);
  if (text === null) return "unknown";
  if (path.endsWith(".json")) {
    const data = yield* decode({ text, path, schema: scriptsSchema });
    if (!data) return "unknown";
    return script({ scripts: data.scripts, name });
  }
  const data = yield* decode({ text, path, schema: tasks });
  if (!data) return "unknown";
  return data.tasks && Object.hasOwn(data.tasks, name) ? "present" : "absent";
});

function script({
  scripts,
  name,
}: {
  scripts: (typeof scriptsSchema.Type)["scripts"];
  name: string;
}): Verdict {
  if (!scripts || !Object.hasOwn(scripts, name)) return "absent";
  return scripts[name]?.trim() ? "present" : "absent";
}

function roots(root: string) {
  const result = [root || "."];
  if (root && root !== ".") result.push(".");
  return result;
}
function file({ view, root, path }: { view: View; root: string; path: string }) {
  const entry = view.snapshot.file(posix.join(root, path));
  return !!entry && entry.mode !== "symlink";
}
function binding(target: string) {
  const [tool, arg, name] = target.split(/\s+/u);
  if (!tool || /[|;&\x60$]/u.test(target)) return;
  if (arg === "run" && name) {
    if (tool === "mise") return { path: "mise-tasks/" + name, manifest: "mise.toml", name };
    if (/^(?:bun|npm|pnpm|yarn)$/u.test(tool))
      return { path: name, manifest: "package.json", name };
  }
  const path = /^(?:bun|node|sh|bash|deno|python3?)$/u.test(tool) ? arg : tool;
  return path ? { path } : undefined;
}

const command = Effect.fnUntraced(function* ({
  view,
  doc,
  target,
}: {
  view: View;
  doc: Contract;
  target: string;
}): Effect.fn.Return<Verdict, GraphError> {
  const entry = binding(target);
  if (!entry) return "unknown";
  for (const root of roots(doc.root)) {
    if (entry.manifest) {
      const status = yield* registered({
        view,
        path: posix.join(root, entry.manifest),
        name: entry.name,
      });
      if (status !== "absent") return status;
    }
    if (file({ view, root, path: entry.path })) return "present";
  }
  return entry.manifest || entry.path.includes("/") ? "absent" : "unknown";
});
type Registry = { names: Set<string>; dynamic: boolean; empty: string[] };
type RegistryFile = { view: View; path: string; result: Registry };
const yaml = Effect.fnUntraced(function* ({ view, path, result }: RegistryFile) {
  const { value: text, gaps } = yield* view.graph.source(path);
  if (gaps.length) result.dynamic = true;
  if (!text || !/^id\s*:/mu.test(text)) return;
  const rule = yield* decode({ text, path, schema: yamlRule });
  if (rule) result.names.add(rule.id);
});

const exported = Effect.fnUntraced(function* ({ view, path, result }: RegistryFile) {
  const facts = yield* view.graph.typescriptFacts(path);
  if (facts.gaps.length) result.dynamic = true;
  for (const entry of facts.value?.moduleUsage.registries ?? []) {
    if (entry.rules === null) result.dynamic = true;
    else if (!entry.rules.length) result.empty.push(path);
    else for (const name of entry.rules) result.names.add(name);
  }
});

type RegistryScope = { view: View; root: string };
const discoverRegistry = Effect.fnUntraced(function* ({ view, root }: RegistryScope) {
  const result: Registry = { names: new Set(), dynamic: false, empty: [] };
  for (const path of pathsOf(view.snapshot)) {
    if (root && !path.startsWith(root + "/")) continue;
    if (/(?:^|\/)(?:tests?|fixtures|__tests__)\/|\.(?:test|spec)\./u.test(path)) continue;
    if (/\.ya?ml$/u.test(path)) yield* yaml({ view, path, result });
    if (/\.[cm]?[jt]sx?$/u.test(path)) yield* exported({ view, path, result });
  }
  return result;
});

const registries = new WeakMap<Graph, Map<string, ReturnType<typeof discoverRegistry>>>();

const registry = Effect.fnUntraced(function* ({ view, root }: RegistryScope) {
  const cache = registries.getOrInsertComputed(view.graph, () => new Map());
  const known = cache.get(root);
  if (known) return yield* known;
  const load = yield* Effect.cached(discoverRegistry({ view, root }));
  return yield* cache.getOrInsert(root, load);
});

type Issue = Claim & { reason: "missing" | "unresolved"; empty?: string };

export const checkerIssues = Effect.fn("tenet.contracts.checkerIssues")(function* ({
  view,
  doc,
}: {
  view: View;
  doc: Contract;
}) {
  const issues: Issue[] = [];
  for (const claim of enforcementClaims(doc)) {
    if (claim.kind === "command") {
      const status = yield* command({ view, doc, target: claim.target });
      if (status !== "present")
        issues.push({ ...claim, reason: status === "unknown" ? "unresolved" : "missing" });
      continue;
    }
    const index = yield* registry({ view, root: doc.root });
    if (index.names.has(claim.target)) continue;
    const issue: Issue = { ...claim, reason: index.dynamic ? "unresolved" : "missing" };
    if (index.empty[0]) issue.empty = index.empty[0];
    issues.push(issue);
  }
  return issues;
});
