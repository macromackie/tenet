import { Effect, Schema } from "effect";
import { grouped, type ReadError } from "../syntax/errors.ts";
import type { GraphIssue } from "../syntax/file-schema.ts";
import {
  ExportOrigin,
  type FileOperations,
  OperationRef,
  type Local,
  type Site,
  type DataCheck,
} from "../syntax/operation-schema.ts";
import { resolutionSchema, type Resolution } from "../resolution/file-queries.ts";
import { classify } from "./primitive-kinds.ts";
import { canonical, operation } from "./operation-log.ts";

type CheckData = (path: string, name: string) => Effect.Effect<boolean, ReadError>;
type Load = (path: string) => Effect.Effect<Resolution<Local | null>, ReadError>;

function candidates(rows: readonly ExportOrigin[], name: string) {
  const exact = rows.filter((e) => e.exportedName === name);
  if (exact.length) return exact;
  const prefix = rows.filter((e) => name.startsWith(e.exportedName + "."));
  if (prefix.length) {
    const longest = prefix.reduce((n, e) => Math.max(n, e.exportedName.length), 0);
    return prefix.filter((e) => e.exportedName.length === longest);
  }
  return rows.filter((e) => e.exportedName === "*" && name !== "default");
}

function forwarded(row: ExportOrigin, name: string) {
  if (row.exportedName === "*") return name;
  const suffix = name.slice(row.exportedName.length);
  if (row.wildcard) return suffix.slice(1);
  return (row.sourceName ?? row.localName) + suffix;
}

type Origin = {
  target: string;
  external: boolean;
  data?: boolean;
  sqlite?: ExportOrigin["sqlite"];
  summary?: ExportOrigin["summary"];
};

function createOrigins(load: Load, checkData: CheckData, gaps: Set<string>, issues: GraphIssue[]) {
  const modules = new Map<string, readonly ExportOrigin[]>();
  const data = new Set<string>();
  const requirements = new Map<string, DataCheck[]>();

  function index(file: string, value: Local) {
    for (const name of value.dataExports) data.add(file + "#" + name);
    for (const check of value.dataChecks) {
      if (!check.exported) continue;
      requirements.getOrInsertComputed(file + "#" + check.exported, () => []).push(check);
    }
  }

  const rows = Effect.fnUntraced(function* (file: string) {
    const known = modules.get(file);
    if (known) return known;
    const result = yield* load(file);
    if (result.issues) issues.push(...result.issues);
    for (const gap of result.gaps) gaps.add(gap);
    if (result.value && !result.gaps.length) index(file, result.value);
    const exports = result.value?.exports.filter((e) => !e.typeOnly) ?? [];
    modules.set(file, exports);
    return exports;
  });

  const checkJson = Effect.fnUntraced(function* (file: string, name: string) {
    const known = yield* checkData(file, name);
    if (!known) gaps.add("Unsupported JSON invocation " + file + "#" + name);
  });

  return { rows, data, requirements, checkJson, gaps, issues };
}
type Origins = ReturnType<typeof createOrigins>;

function matches(targets: Origin[], check: DataCheck) {
  const [target] = targets;
  if (!target || targets.length !== 1) return false;
  if (target.summary === "story") return false;
  if (check.expects === "wrapper" || check.expects === "component")
    return target.summary === check.expects;
  return target.data && (!check.expects || check.expects === "data" || target.summary === "schema");
}

const proven = Effect.fnUntraced(function* (origins: Origins, id: string, seen: Set<string>) {
  if (origins.data.has(id)) return true;
  const checks = origins.requirements.get(id);
  if (!checks) return false;
  for (const check of checks) {
    const targets = yield* resolve(origins, check.path, check.name, seen);
    if (!matches(targets, check)) return false;
  }
  origins.data.add(id);
  return true;
});

function externalOrigin(origins: Origins, specifier: string, name: string) {
  if (specifier.endsWith(".json"))
    origins.gaps.add("Unsupported external JSON invocation " + specifier + "#" + name);
  return { target: canonical({ specifier, name }), external: true };
}

function localSummary(row: ExportOrigin, name: string) {
  if (row.exportedName !== name) return {};
  return { sqlite: row.sqlite, summary: row.summary };
}

const resolve = Effect.fnUntraced(function* (
  origins: Origins,
  file: string,
  name: string,
  seen = new Set<string>(),
): Effect.fn.Return<Origin[], ReadError> {
  const id = file + "#" + name;
  if (file.endsWith(".json")) {
    yield* origins.checkJson(file, name);
    return [];
  }
  if (seen.has(id) || seen.size >= 128) {
    origins.gaps.add("Unresolved export chain " + id);
    return [];
  }
  seen.add(id);
  const targets: Origin[] = [];
  for (const row of candidates(yield* origins.rows(file), name)) {
    const symbol = forwarded(row, name);
    if (row.sourcePath && symbol)
      targets.push(...(yield* resolve(origins, row.sourcePath, symbol, seen)));
    else if (row.sourceModule && symbol)
      targets.push(externalOrigin(origins, row.sourceModule, symbol));
    else
      targets.push({
        target: id,
        external: false,
        ...localSummary(row, name),
        data: yield* proven(origins, id, seen),
      });
  }
  seen.delete(id);
  return targets;
});

const members = Effect.fnUntraced(function* (
  origins: Origins,
  file: string,
  name: string,
  seen = new Set<string>(),
): Effect.fn.Return<ExportOrigin[], ReadError> {
  const id = file + "#" + name;
  if (file.endsWith(".json") || seen.has(id) || seen.size >= 128) return [];
  seen.add(id);
  const rows = yield* origins.rows(file);
  const result = rows.filter((e) => e.exportedName.startsWith(name + "."));
  for (const row of candidates(rows, name)) {
    if (!row.sourcePath) continue;
    const next = forwarded(row, name);
    if (!next) continue;
    for (const child of yield* members(origins, row.sourcePath, next, seen)) {
      result.push({ ...child, exportedName: name + child.exportedName.slice(next.length) });
    }
  }
  seen.delete(id);
  return result;
});

const checkImports = Effect.fnUntraced(function* (checks: Local["dataChecks"], origins: Origins) {
  for (const check of checks) {
    if (check.deferred) continue;
    const targets = yield* resolve(origins, check.path, check.name);
    if (!matches(targets, check)) origins.gaps.add(check.gap);
  }
});

const expand = Effect.fnUntraced(function* (local: Local, origins: Origins) {
  const exports: ExportOrigin[] = [];
  for (const row of local.exports) {
    if (row.typeOnly || row.wildcard || !row.sourcePath || !row.sourceName) continue;
    for (const child of yield* members(origins, row.sourcePath, row.sourceName)) {
      const exportedName = row.exportedName + child.exportedName.slice(row.sourceName.length);
      exports.push({ ...child, path: row.path, line: row.line, column: row.column, exportedName });
    }
  }
  return exports;
});

function resolveSite(site: Site, origins: Origins, targets: Origin[]) {
  const { path, line, column, symbol, factory } = site;
  const [origin] = targets;
  const at = path + ":" + line + ":" + column;
  if (targets.length > 1) origins.gaps.add(at + " ambiguous export " + symbol);
  if (factory && !origin) origins.gaps.add(at + " unsupported dynamic callee");
  if (!origin) return;
  const target = origin.target + (factory ? "()" : "");
  const kind = origin.external
    ? classify({ target, origin: "import", language: "typescript" })
    : site.kind;
  if (kind === site.kind && target === site.target) return;
  return { target, kind };
}

// Linking only changes targets and appends forwarded exports. IDs depend on final site order.
const Change = Schema.Struct({
  index: Schema.Natural,
  target: OperationRef.fields.target,
  kind: OperationRef.fields.kind,
});
const Links = Schema.Struct({
  changes: Schema.Array(Change),
  forwarded: Schema.Array(ExportOrigin),
});
type Links = typeof Links.Type;

export function linkSchema(local: Local) {
  return resolutionSchema(Links).check(
    Schema.makeFilter(
      ({ value: { changes, forwarded } }) =>
        changes.every(
          ({ index }, i) => index < local.sites.length && index > (changes[i - 1]?.index ?? -1),
        ) && forwarded.every((item) => item.path === local.path),
    ),
  );
}

const linkedSite = Effect.fnUntraced(function* (site: Site, origins: Origins) {
  if (site.callback) {
    const { path, name, slot } = site.callback;
    const targets = yield* resolve(origins, path, name);
    if (targets.length === 1 && targets[0]?.sqlite?.includes(slot))
      return { kind: "raw-sql" as const, target: "sqlite.DatabaseSync.exec" };
    return;
  }
  if (!site.targetPath || !site.symbol) return;
  return resolveSite(site, origins, yield* resolve(origins, site.targetPath, site.symbol));
});

export const link = Effect.fnUntraced(function* (
  local: Local,
  coverage: Omit<Resolution<Local>, "value">,
  load: Load,
  checkData: CheckData,
): Effect.fn.Return<Resolution<Links>, ReadError> {
  const gaps = new Set([...coverage.gaps, ...local.operationGaps]);
  const origins = createOrigins(load, checkData, gaps, [...coverage.issues]);
  yield* checkImports(local.dataChecks, origins);
  const changes: (typeof Change.Type)[] = [];
  if (local.language === "typescript") {
    for (const [index, site] of local.sites.entries()) {
      const resolved = yield* linkedSite(site, origins);
      if (resolved) changes.push({ index, ...resolved });
    }
  }
  const forwarded = local.language === "typescript" ? yield* expand(local, origins) : [];
  const { issues = [] } = grouped(origins.issues);
  return { value: { changes, forwarded }, issues, gaps: [...gaps], warnings: [] };
});

export function operations(local: Local, { changes, forwarded }: Links): FileOperations {
  const { path } = local;
  const calls: FileOperations["calls"][number][] = [];
  const operations: OperationRef[] = [];
  const counts = new Map<string, number>();
  let next = 0;
  for (const [index, site] of local.sites.entries()) {
    const { line, column, targetPath, symbol, factory } = site;
    if (symbol && !factory && !targetPath?.endsWith(".json"))
      calls.push({ path, line, column, targetPath, symbol });
    const change = changes[next];
    const resolved = change?.index === index ? change : undefined;
    if (resolved) next++;
    operations.push(operation(site, resolved, counts));
  }
  return { path, operations, calls, exports: [...local.exports, ...forwarded] };
}
