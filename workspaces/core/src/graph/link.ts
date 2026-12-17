import type { DataCheck } from "./data.ts";
import { Effect } from "effect";
import { grouped } from "./errors.ts";
import type {
  GraphIssue,
  ExportOrigin,
  FileOperations,
  OperationRef,
  Resolution,
} from "./model.ts";
import { classify } from "./primitives.ts";
import { canonical, operation, type Site } from "./operations.ts";
import type { Local as Syntax } from "./decode.ts";
import type { ReadError } from "./errors.ts";

type Local = typeof Syntax.Type;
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

type Origin = { target: string; external: boolean; data?: boolean };

class Origins {
  private readonly modules = new Map<string, readonly ExportOrigin[]>();
  private readonly data = new Set<string>();
  private readonly requirements = new Map<string, DataCheck[]>();
  constructor(
    private load: Load,
    private checkData: CheckData,
    readonly gaps: Set<string>,
    readonly issues: GraphIssue[],
  ) {}
  private index(file: string, value: Local) {
    for (const name of value.dataExports) this.data.add(file + "#" + name);
    const checks = value.dataChecks;
    for (const check of checks)
      if (check.exported)
        this.requirements.getOrInsertComputed(file + "#" + check.exported, () => []).push(check);
  }
  rows(file: string) {
    return Effect.gen({ self: this }, function* () {
      const known = this.modules.get(file);
      if (known) return known;
      const { value, gaps, issues } = yield* this.load(file);
      if (issues) this.issues.push(...issues);
      for (const gap of gaps) this.gaps.add(gap);
      if (value && !gaps.length) this.index(file, value);
      const rows = value?.exports.filter((e) => !e.typeOnly) ?? [];
      this.modules.set(file, rows);
      return rows;
    });
  }

  private proven(id: string, seen: Set<string>): Effect.Effect<boolean, ReadError> {
    return Effect.gen({ self: this }, function* () {
      if (this.data.has(id)) return true;
      const checks = this.requirements.get(id);
      if (!checks) return false;
      for (const check of checks) {
        const origins = yield* this.resolve(check.path, check.name, seen);
        if (origins.length !== 1 || !origins[0]?.data) return false;
      }
      this.data.add(id);
      return true;
    });
  }

  resolve(
    file: string,
    name: string,
    seen = new Set<string>(),
  ): Effect.Effect<Origin[], ReadError> {
    if (file.endsWith(".json"))
      return Effect.map(this.checkData(file, name), (known) => {
        if (!known) this.gaps.add("Unsupported JSON invocation " + file + "#" + name);
        return [];
      });
    return Effect.gen({ self: this }, function* () {
      const id = file + "#" + name;

      if (seen.has(id) || seen.size >= 128) {
        this.gaps.add("Unresolved export chain " + id);
        return [];
      }
      seen.add(id);
      const targets: Origin[] = [];
      for (const row of candidates(yield* this.rows(file), name)) {
        const symbol = forwarded(row, name);
        if (row.sourcePath && symbol)
          targets.push(...(yield* this.resolve(row.sourcePath, symbol, seen)));
        else if (row.sourceModule && symbol) {
          if (row.sourceModule.endsWith(".json"))
            this.gaps.add(
              "Unsupported external JSON invocation " + row.sourceModule + "#" + symbol,
            );
          const target = canonical({ specifier: row.sourceModule, name: symbol });
          targets.push({ target, external: true });
        } else targets.push({ target: id, external: false, data: yield* this.proven(id, seen) });
      }
      seen.delete(id);
      return targets;
    });
  }

  members(
    file: string,
    name: string,
    seen = new Set<string>(),
  ): Effect.Effect<ExportOrigin[], ReadError> {
    return Effect.gen({ self: this }, function* () {
      const id = file + "#" + name;
      if (file.endsWith(".json") || seen.has(id) || seen.size >= 128) return [];
      seen.add(id);
      const rows = yield* this.rows(file);
      const result = rows.filter((e) => e.exportedName.startsWith(name + "."));
      for (const row of candidates(rows, name)) {
        if (!row.sourcePath) continue;
        const next = forwarded(row, name);
        if (!next) continue;
        for (const child of yield* this.members(row.sourcePath, next, seen)) {
          result.push({ ...child, exportedName: name + child.exportedName.slice(next.length) });
        }
      }
      seen.delete(id);
      return result;
    });
  }
}

const checkImports = Effect.fnUntraced(function* (checks: Local["dataChecks"], origins: Origins) {
  for (const check of checks) {
    const targets = yield* origins.resolve(check.path, check.name);
    if (targets.length !== 1 || !targets[0]?.data) origins.gaps.add(check.gap);
  }
});

const expand = Effect.fnUntraced(function* (local: Local, origins: Origins) {
  const exports = [...local.exports];
  for (const row of local.exports) {
    if (row.typeOnly || row.wildcard || !row.sourcePath || !row.sourceName) continue;
    for (const child of yield* origins.members(row.sourcePath, row.sourceName)) {
      const exportedName = row.exportedName + child.exportedName.slice(row.sourceName.length);
      exports.push({ ...child, path: row.path, line: row.line, column: row.column, exportedName });
    }
  }
  return exports;
});

const resolveSite = Effect.fnUntraced(function* (s: Site, origins: Origins) {
  if (!s.targetPath || !s.symbol) return s;
  const targets = yield* origins.resolve(s.targetPath, s.symbol);
  const [origin] = targets;
  const at = s.path + ":" + s.line + ":" + s.column;
  if (targets.length > 1) origins.gaps.add(at + " ambiguous export " + s.symbol);
  if (s.factory && !origin) origins.gaps.add(at + " unsupported dynamic callee");
  if (!origin) return s;
  const target = origin.target + (s.factory ? "()" : "");
  const kind = origin.external
    ? classify({ target, origin: "import", language: "typescript" })
    : s.kind;
  return { ...s, target, kind };
});

export const link = Effect.fnUntraced(function* (
  local: Local,
  coverage: Omit<Resolution<Local>, "value">,
  load: Load,
  checkData: CheckData,
) {
  const { path, language } = local.file;
  const gaps = new Set([...coverage.gaps, ...local.operationGaps]);
  const origins = new Origins(load, checkData, gaps, [...(coverage.issues ?? [])]);
  yield* checkImports(local.dataChecks, origins);
  const calls: FileOperations["calls"][number][] = [];
  const operations: OperationRef[] = [];
  const counts = new Map<string, number>();
  for (const site of local.sites) {
    const { line, column, targetPath, symbol } = site;
    if (symbol && !site.factory && !targetPath?.endsWith(".json"))
      calls.push({ path, line, column, targetPath, symbol });
    const resolved = language === "typescript" ? yield* resolveSite(site, origins) : site;
    operations.push(operation(resolved, counts));
  }
  const exports = language === "typescript" ? yield* expand(local, origins) : local.exports;
  return {
    value: { path, operations, calls, exports },
    ...grouped(origins.issues),
    gaps: [...gaps],
  };
});
