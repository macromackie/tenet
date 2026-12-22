import type { Constructions, Requirement } from "./data-construction.ts";
import type { Binding } from "../syntax/scopes.ts";
import type { DataCheck } from "../syntax/operation-schema.ts";
import type { Source } from "../syntax/source.ts";

type Gap = { start: number; message: string };

function mayCarryOperation(binding: Binding) {
  const values = new Set([binding]);
  for (const value of values) {
    if (!value.local || value.driver || value.callable || value.unknownCallable) return true;
    const receiver = value.index?.receiver;
    if (receiver) values.add(receiver);
    if (value.members) for (const child of value.members.values()) values.add(child);
  }
  return false;
}

function importedValue(binding: Binding) {
  return binding.specifier && binding.name !== "*" && !binding.typeOnly;
}

function dependencies(binding: Binding, imports: Set<Binding>, seen: Set<Binding>): boolean {
  if (binding.open || seen.has(binding)) return false;
  if (binding.scalar || binding.scalarElements) return true;
  if (importedValue(binding)) {
    imports.add(binding);
    return true;
  }
  seen.add(binding);
  const receiver = binding.index?.receiver;
  const safe = receiver
    ? dependencies(receiver, imports, seen)
    : binding.members?.values().every((child) => dependencies(child, imports, seen));
  seen.delete(binding);
  return safe === true;
}

function knownMembers(binding: Binding) {
  const values = new Set([binding]);
  for (const value of values) {
    if (value.open || value.dynamic || value.driver) return false;
    if (value.members) {
      for (const child of value.members.values()) {
        if (values.has(child)) return false;
        values.add(child);
      }
    } else if (!value.scalar && !value.callable) return false;
  }
  return true;
}

export class DataBindings {
  readonly dataExports: string[] = [];
  readonly dataChecks: DataCheck[] = [];
  constructions?: Constructions;

  private readonly source: Source;
  private readonly paths: Map<string, string | null>;
  // Only connected modules with no primitive escapes may use this shortcut.
  primitive: boolean;
  constructor({
    source,
    paths,
    primitive,
  }: {
    source: Source;
    paths: Map<string, string | null>;
    primitive: boolean;
  }) {
    this.source = source;
    this.paths = paths;
    this.primitive = primitive;
  }

  construct(local: string, exported: string, start: number, binding?: Binding | null) {
    const analysis = this.constructions;
    if (!analysis) return;
    const proof = analysis.summary(local, binding);
    if (!proof) {
      if (analysis.wrapped(local))
        this.source.gap(start, "unresolved aggregate export " + exported);
      return;
    }
    if (["wrapper", "component"].includes(proof.kind)) return proof.kind;
    const checks = this.requirements(proof.needs, exported, start);
    if (!checks) return;
    this.recordChecks(checks, !!binding?.members || analysis.wrapped(local));
    if (!checks.length && proof.kind !== "story") this.dataExports.push(exported);
    return proof.kind;
  }

  private recordChecks(checks: DataCheck[], aggregate: boolean) {
    // A scalar factory needs evidence only when a consumer relies on it as data.
    for (const check of checks)
      this.dataChecks.push(aggregate ? check : { ...check, deferred: true });
  }

  private requirements(needs: readonly Requirement[], exported: string, start: number) {
    const checks: DataCheck[] = [];
    const at = this.source.at(start);
    const gap =
      at.path + ":" + at.line + ":" + at.column + " unresolved aggregate export " + exported;
    for (const {
      binding: { specifier, name },
      expects,
    } of needs) {
      const path = specifier && this.paths.get(specifier);
      if (!path) return;
      if (path.endsWith(".json")) {
        if (expects !== "data") return;
        continue;
      }
      checks.push({ path, name, expects, exported, gap });
    }
    return checks;
  }

  exported(name: string, binding: Binding) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && !imports.size) this.dataExports.push(name);
  }

  checkExport(start: number, name: string, binding: Binding) {
    if (!binding.members && !binding.dynamic && !binding.open) return;
    if (this.primitive && binding.members && !binding.index && knownMembers(binding)) return;
    const message = "unresolved aggregate export " + name;
    if (binding.index && !binding.local) {
      const gap = {
        start: binding.index.start,
        message: "dynamic member binding (" + message + ")",
      };
      this.require(binding, [gap], name);
    } else this.require(binding, [{ start, message }], name);
  }

  passed(binding: Binding, callback: boolean) {
    if (!binding.index && !binding.members) return;
    const values = new Set([binding]);
    for (const value of values) {
      if (value.index && (callback || this.needsProof(value)))
        this.checkIndex(value, value.index.start);
      if (value.members) for (const child of value.members.values()) values.add(child);
    }
  }

  private needsProof(value: Binding) {
    return !this.primitive && !value.index?.projected && mayCarryOperation(value);
  }

  checkIndex(binding: Binding, start: number, callee?: number) {
    if (this.primitive && binding.index?.projected && !sensitive(binding.name)) return true;
    const gaps = [{ start, message: "dynamic member binding" }];
    if (callee !== undefined)
      gaps.push({ start: callee, message: "unsupported dynamic callee (dynamic member)" });
    return this.require(binding, gaps);
  }

  private require(binding: Binding, gaps: Gap[], exported?: string) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && this.checkImports(imports, gaps, exported))
      return true;
    for (const gap of gaps) this.source.gap(gap.start, gap.message);
    return false;
  }

  private checkImports(imports: Set<Binding>, gaps: Gap[], exported?: string) {
    const checks: DataCheck[] = [];
    for (const { specifier, name } of imports) {
      const path = specifier && this.paths.get(specifier);
      if (!path) return false;
      if (path.endsWith(".json")) continue;
      for (const { start, message } of gaps) {
        const at = this.source.at(start);
        const gap = at.path + ":" + at.line + ":" + at.column + " " + message;
        checks.push(exported ? { path, name, gap, exported } : { path, name, gap });
      }
    }
    if (exported && !checks.length && imports.size) this.dataExports.push(exported);
    this.dataChecks.push(...checks);
    return true;
  }
}

export function sensitive(name: string) {
  return /(?:^|\.)(?:raw|exec(?:Sync)?|unsafe|eval|Function|spawn(?:Sync)?|execFile(?:Sync)?|fork|\$?(?:query|execute)Raw(?:Unsafe)?|rawQuery|rawSql)$/u.test(
    name,
  );
}
