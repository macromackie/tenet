import type { Binding } from "./scopes.ts";
import type { Local } from "./decode.ts";
import type { Source } from "./source.ts";

type Check = (typeof Local.Type)["dataChecks"][number];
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

export class DataBindings {
  readonly dataExports: string[] = [];
  readonly dataChecks: Check[] = [];

  constructor(
    private readonly source: Source,
    private readonly paths: Map<string, string | null>,
  ) {}

  exported(name: string, binding: Binding) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && !imports.size) this.dataExports.push(name);
  }

  checkExport(start: number, name: string, binding: Binding) {
    if (!binding.members && !binding.dynamic && !binding.open) return;
    const message = "unresolved aggregate export " + name;
    if (binding.index && !binding.local) {
      const gap = {
        start: binding.index.start,
        message: "dynamic member binding (" + message + ")",
      };
      this.require(binding, [gap]);
    } else this.require(binding, [{ start, message }]);
  }

  passed(binding: Binding, callback: boolean) {
    if (!binding.index && !binding.members) return;
    const values = new Set([binding]);
    for (const value of values) {
      if (value.index && (callback || (!value.index.projected && mayCarryOperation(value))))
        this.checkIndex(value, value.index.start);
      if (value.members) for (const child of value.members.values()) values.add(child);
    }
  }

  checkIndex(binding: Binding, start: number, callee?: number) {
    const gaps = [{ start, message: "dynamic member binding" }];
    if (callee !== undefined)
      gaps.push({ start: callee, message: "unsupported dynamic callee (dynamic member)" });
    return this.require(binding, gaps);
  }

  private require(binding: Binding, gaps: Gap[]) {
    const imports = new Set<Binding>();
    if (dependencies(binding, imports, new Set()) && this.checkImports(imports, gaps)) return true;
    for (const gap of gaps) this.source.gap(gap.start, gap.message);
    return false;
  }

  private checkImports(imports: Set<Binding>, gaps: Gap[]) {
    for (const { specifier, name } of imports) {
      const path = specifier && this.paths.get(specifier);
      if (!path) return false;
      if (path.endsWith(".json")) continue;
      for (const { start, message } of gaps) {
        const at = this.source.at(start);
        const gap = at.path + ":" + at.line + ":" + at.column + " " + message;
        this.dataChecks.push({ path, name, gap });
      }
    }
    return true;
  }
}
