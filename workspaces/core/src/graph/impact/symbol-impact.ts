import { Effect } from "effect";
import { parseSync } from "oxc-parser";
import { GraphParseError, type ReadError } from "../syntax/errors.ts";
import { grammar, parserOptions, type CallerModel } from "../resolution/summaries.ts";
import { directiveComments, stripSpans } from "../syntax/ast-scan.ts";
import { analyzeModule, localFlow, propagateLocals, type ModuleModel } from "./module-bindings.ts";
import type { FileQueries } from "../resolution/file-queries.ts";
import type { ImpactParser } from "./caller-model.ts";

type ExportDiff =
  | { readonly kind: "none" }
  | { readonly kind: "all" }
  | { readonly kind: "symbols"; readonly names: ReadonlySet<string> };

type Taint = ReadonlySet<string> | "all";
type CallerPropagation =
  | { readonly affected: false }
  | { readonly affected: true; readonly tainted: Taint };

function sameList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function sameComments(
  a: readonly (readonly [string, string])[],
  b: readonly (readonly [string, string])[],
) {
  return a.length === b.length && a.every(([t, v], i) => t === b[i]?.[0] && v === b[i]?.[1]);
}

function orderFlipped(name: string, base: ModuleModel, head: ModuleModel) {
  const b = base.bindings.get(name);
  const h = head.bindings.get(name);
  if (!b || !h) return false;
  for (const ref of new Set([...b.refs, ...h.refs])) {
    if (ref === name) continue;
    const br = base.bindings.get(ref);
    const hr = head.bindings.get(ref);
    if (br && hr && b.order < br.order !== h.order < hr.order) return true;
  }
  return false;
}

function topLevelCompatible(base: ModuleModel, head: ModuleModel) {
  if (base.opaque || head.opaque) return false;
  return (
    sameList(
      base.wildcardReexports.map((w) => w.ast),
      head.wildcardReexports.map((w) => w.ast),
    ) &&
    sameList(
      base.statements.map((s) => s.ast),
      head.statements.map((s) => s.ast),
    )
  );
}

function diffBindings(base: ModuleModel, head: ModuleModel) {
  const locals = new Set<string>();
  for (const name of new Set([...base.bindings.keys(), ...head.bindings.keys()])) {
    const ba = base.bindings.get(name)?.asts ?? [];
    const ha = head.bindings.get(name)?.asts ?? [];
    if (!sameList(ba, ha) || orderFlipped(name, base, head)) locals.add(name);
  }
  return locals;
}

function collectExported(
  models: readonly ModuleModel[],
  locals: ReadonlySet<string>,
  names: Set<string>,
) {
  for (const model of models) {
    for (const [exp, entries] of model.exports) {
      if (entries.some((e) => e.local !== null && locals.has(e.local))) names.add(exp);
    }
  }
}

function diffModels(base: ModuleModel, head: ModuleModel): ExportDiff {
  if (!topLevelCompatible(base, head)) return { kind: "all" };
  const locals = diffBindings(base, head);
  const names = new Set<string>();
  for (const exp of new Set([...base.exports.keys(), ...head.exports.keys()])) {
    const ba = (base.exports.get(exp) ?? []).map((e) => e.ast);
    const ha = (head.exports.get(exp) ?? []).map((e) => e.ast);
    if (!sameList(ba, ha)) names.add(exp);
  }
  if (propagateLocals([localFlow(base), localFlow(head)], locals)) return { kind: "all" };
  collectExported([base, head], locals, names);
  return { kind: "symbols", names };
}

export const changedExports = Effect.fnUntraced(function* ({
  path,
  base,
  head,
}: {
  path: string;
  base: string;
  head: string;
}): Effect.fn.Return<ExportDiff, GraphParseError> {
  const { suffix } = grammar(path, "typescript");
  const parsed = yield* Effect.try({
    try: () => ({
      before: parseSync("file" + suffix, base, parserOptions),
      after: parseSync("file" + suffix, head, parserOptions),
    }),
    catch: (cause) => new GraphParseError({ message: path, cause }),
  });
  const { before, after } = parsed;
  if (before.errors.length || after.errors.length) return { kind: "all" };
  if (
    before.program.sourceType !== after.program.sourceType ||
    before.program.hashbang?.value !== after.program.hashbang?.value ||
    !sameComments(directiveComments(path, before.comments), directiveComments(path, after.comments))
  )
    return { kind: "all" };
  if (stripSpans(before.program) === stripSpans(after.program)) return { kind: "none" };
  return diffModels(
    analyzeModule(path, before.program, "diff"),
    analyzeModule(path, after.program, "diff"),
  );
});

function matchTaint(tainted: Taint, name: string) {
  return tainted === "all" || tainted.has(name);
}

function escalatesCaller(model: CallerModel, specifiers: ReadonlySet<string>, tainted: Taint) {
  if (model.wildcards.some((w) => specifiers.has(w))) return true;
  if (model.imports.some((imp) => specifiers.has(imp.specifier) && imp.namespace)) return true;
  return model.typeImports.some(
    (t) => specifiers.has(t.specifier) && (t.imported === "*" || matchTaint(tainted, t.imported)),
  );
}

function reexports(model: CallerModel, specifiers: ReadonlySet<string>, tainted: Taint) {
  const exports = new Set<string>();
  for (const e of model.exports) {
    if (e.specifier && specifiers.has(e.specifier) && e.imported && matchTaint(tainted, e.imported))
      exports.add(e.exported);
  }
  return exports;
}

function matchCallerModel(
  model: CallerModel,
  specifiers: ReadonlySet<string>,
  tainted: Taint,
): CallerPropagation {
  if (escalatesCaller(model, specifiers, tainted)) return { affected: true, tainted: "all" };
  const locals = new Set<string>();
  const exports = reexports(model, specifiers, tainted);
  for (const imp of model.imports) {
    if (specifiers.has(imp.specifier) && matchTaint(tainted, imp.imported)) locals.add(imp.local);
  }
  if (locals.size + exports.size === 0) return { affected: false };
  if (propagateLocals([model], locals)) return { affected: true, tainted: "all" };
  for (const e of model.exports)
    if (e.local !== null && locals.has(e.local)) exports.add(e.exported);
  return { affected: true, tainted: exports };
}

type PropagateInput = {
  readonly caller: string;
  readonly target: string;
  readonly tainted: Taint;
  readonly imports: FileQueries["imports"];
  readonly parse: ImpactParser;
};

const propagateCaller = Effect.fnUntraced(function* ({
  caller,
  target,
  tainted,
  imports,
  parse,
}: PropagateInput): Effect.fn.Return<CallerPropagation, ReadError> {
  const links = yield* imports(caller);
  if (links.issues.length || links.gaps.length) return { affected: true, tainted: "all" };
  const exact = links.value.filter((e) => e.to === target);
  const candidate = links.value.some((e) => e.to !== target && e.candidates?.includes(target));
  if (candidate || !exact.length) return { affected: true, tainted: "all" };
  if (exact.some((e) => e.kind === "require" || e.kind === "dynamic" || e.sideEffectOnly))
    return { affected: true, tainted: "all" };
  const model = yield* parse.callerModel(caller);
  if (!model) return { affected: true, tainted: "all" };
  const specifiers = new Set(exact.map((e) => e.specifier));
  return matchCallerModel(model, specifiers, tainted);
});

function mergeTaint(map: Map<string, Set<string> | "all">, path: string, next: Taint) {
  const prev = map.get(path);
  if (prev === "all") return false;
  if (next === "all") {
    map.set(path, "all");
    return true;
  }
  if (!next.size) return false;
  const target = prev ?? new Set<string>();
  const before = target.size;
  for (const name of next) target.add(name);
  if (!prev) map.set(path, target);
  return target.size > before;
}

export const impactTraverse = Effect.fnUntraced(function* ({
  roots,
  symbols,
  graph,
  parse,
  incoming,
  onCaller,
}: {
  roots: readonly string[];
  symbols: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  graph: Pick<FileQueries, "imports" | "reverse">;
  parse: ImpactParser;
  incoming: Map<string, readonly string[]>;
  onCaller: (caller: string) => void;
}) {
  const tainted = new Map<string, Set<string> | "all">();
  const queue: string[] = [];
  const queued = new Set<string>();
  function enqueue(path: string, next: Taint) {
    if (!mergeTaint(tainted, path, next) || queued.has(path)) return;
    queued.add(path);
    queue.push(path);
  }
  for (const root of roots) enqueue(root, symbols?.get(root) ?? "all");
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i];
    if (!path) continue;
    queued.delete(path);
    const current = tainted.get(path);
    if (!current) continue;
    const reverse = yield* graph.reverse(path);
    incoming.set(path, reverse.value);
    for (const caller of reverse.value) {
      const prop = yield* propagateCaller({
        caller,
        target: path,
        tainted: current,
        imports: graph.imports,
        parse,
      });
      if (!prop.affected) continue;
      onCaller(caller);
      enqueue(caller, prop.tainted);
    }
  }
});
