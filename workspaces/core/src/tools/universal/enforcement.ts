import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { enforcementClaims, type Contract } from "../../contracts/index.ts";
import type { Inspection } from "../inspection.ts";

type Claim = ReturnType<typeof enforcementClaims>[number];
type Verdict = "present" | "absent" | "unknown";

const scripts = Schema.Struct({
  scripts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
const tasks = Schema.Struct({
  tasks: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});
const yamlRule = Schema.Struct({
  id: Schema.String,
  rule: Schema.Record(Schema.String, Schema.Unknown),
});

function decode<A>(text: string, path: string, schema: Schema.ConstraintDecoder<A>) {
  return Effect.try(() => {
    if (path.endsWith(".toml")) return Bun.TOML.parse(text);
    if (path.endsWith(".json")) return JSON.parse(text);
    return Bun.YAML.parse(text);
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.orElseSucceed(() => null),
  );
}

const registered = Effect.fnUntraced(function* (
  check: Inspection,
  path: string,
  name: string,
): Effect.fn.Return<Verdict> {
  const text = yield* check.text(path);
  if (text === null) return "absent";
  if (path.endsWith(".json")) {
    const data = yield* decode(text, path, scripts);
    if (!data) return "unknown";
    return data.scripts?.[name]?.trim() ? "present" : "absent";
  }
  const data = yield* decode(text, path, tasks);
  if (!data) return "unknown";
  return data.tasks && Object.hasOwn(data.tasks, name) ? "present" : "absent";
});

function roots(root: string) {
  const result = [root || "."];
  if (root && root !== ".") result.push(".");
  return result;
}
function file(check: Inspection, root: string, path: string) {
  const entry = check.ctx.snapshot.file(posix.join(root, path));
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

const command = Effect.fnUntraced(function* (
  check: Inspection,
  doc: Contract,
  target: string,
): Effect.fn.Return<Verdict> {
  const entry = binding(target);
  if (!entry) return "unknown";
  for (const root of roots(doc.root)) {
    if (entry.manifest) {
      const status = yield* registered(check, posix.join(root, entry.manifest), entry.name);
      if (status !== "absent") return status;
    }
    if (file(check, root, entry.path)) return "present";
  }
  return entry.manifest || entry.path.includes("/") ? "absent" : "unknown";
});
type Registry = { names: Set<string>; dynamic: boolean; empty: string[] };
const yaml = Effect.fnUntraced(function* (check: Inspection, path: string, result: Registry) {
  const text = yield* check.text(path);
  if (!text || !/^id\s*:/mu.test(text)) return;
  const rule = yield* decode(text, path, yamlRule);
  if (rule) result.names.add(rule.id);
});

const exported = Effect.fnUntraced(function* (check: Inspection, path: string, result: Registry) {
  const facts = yield* check.ctx.graph.typescriptFacts(path);
  if (facts.gaps.length) result.dynamic = true;
  for (const entry of facts.value?.moduleUsage.registries ?? []) {
    if (entry.rules === null) result.dynamic = true;
    else if (!entry.rules.length) result.empty.push(path);
    else for (const name of entry.rules) result.names.add(name);
  }
});

const registry = Effect.fnUntraced(function* (check: Inspection, root: string) {
  const result: Registry = { names: new Set(), dynamic: false, empty: [] };
  for (const path of check.ctx.snapshot.glob("**/*")) {
    if (root && !path.startsWith(root + "/")) continue;
    if (/(?:^|\/)(?:tests?|fixtures|__tests__)\/|\.(?:test|spec)\./u.test(path)) continue;
    if (/\.ya?ml$/u.test(path)) yield* yaml(check, path, result);
    if (/\.[cm]?[jt]sx?$/u.test(path)) yield* exported(check, path, result);
  }
  return result;
});

export const verifiableEnforcement = Effect.fnUntraced(function* (check: Inspection) {
  const doc = check.ctx.policy.contracts.find((c) => c.id === check.item.id);
  if (!doc) return void check.gaps.add("Missing contract " + check.item.id);
  let index: Registry | undefined;
  for (const claim of enforcementClaims(doc)) {
    if (claim.kind === "command") {
      report(check, doc, claim, yield* command(check, doc, claim.target));
      continue;
    }
    index ??= yield* registry(check, doc.root);
    if (index.names.has(claim.target)) continue;
    report(check, doc, claim, index.dynamic ? "unknown" : "absent", index.empty[0]);
  }
});

function report(check: Inspection, doc: Contract, claim: Claim, status: Verdict, empty?: string) {
  if (status === "present") return;
  const { target, line, kind } = claim;
  if (status === "unknown") {
    check.gaps.add(doc.path + " cannot statically verify " + target + ".");
    return;
  }
  const detail = empty ? " " + empty + " exports an empty rules array." : "";
  check.fail(
    { path: doc.path, line, column: 1 },
    "Missing " + kind + " enforcement for " + target + "." + detail,
    "The contract promises a check that is absent.",
    JSON.stringify([doc.id, kind, target]),
  );
}
