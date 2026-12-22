import type * as Oxc from "oxc-parser";
import type { Binding, Scope } from "../syntax/scopes.ts";
import { classify } from "./primitive-kinds.ts";
import { DataBindings } from "./data-bindings.ts";
import type { ExportOrigin, OperationRef, Site } from "../syntax/operation-schema.ts";
import type { FileFacts, Span } from "../syntax/file-schema.ts";
import type { Source } from "../syntax/source.ts";

export function canonical(binding: Binding) {
  if (binding.specifier === null) return binding.name;
  const module = binding.specifier
    .replace(/^node:/u, "")
    .replaceAll("/", ".")
    .replaceAll("::", ".");
  if (binding.name === "*" || binding.name === "default") return module;
  if (binding.specifier.includes("::") || binding.specifier === "urllib.request") {
    const [first] = binding.name.split(".");
    if (first && module.endsWith("." + first)) return module + binding.name.slice(first.length);
  }
  return module + "." + binding.name.replace(/^default\./u, "");
}

type Target = Pick<OperationRef, "kind" | "target">;
export function operation(
  site: Site,
  resolved: Target | undefined,
  counts: Map<string, number>,
): OperationRef {
  const { path, line, column, owner, callee } = site;
  const { kind, target } = resolved ?? site;
  const key = path + "@" + owner + ":" + kind + ":" + target;
  const count = counts.get(key) ?? 0;
  counts.set(key, count + 1);
  return { path, line, column, kind, target, callee, id: key + "#" + count };
}

function definedLocally(binding?: Binding | null) {
  return binding?.local && binding.callable?.body && !binding.name.includes(".");
}

function invocationOrigin(binding?: Binding | null) {
  if (binding === null || binding?.local) return "local";
  return binding?.specifier ? "import" : "global";
}

export class Operations {
  readonly keys = new WeakMap<Oxc.Expression, string[]>();
  readonly sites: Site[] = [];
  readonly sqlite = new Map<string, string[]>();
  readonly exports: ExportOrigin[] = [];
  private readonly paths = new Map<string, string | null>();
  readonly data: DataBindings;
  readonly callbacks = new WeakSet<Oxc.ParamPattern>();

  readonly source: Source;
  readonly file: FileFacts;
  get primitive() {
    return this.data.primitive;
  }
  constructor({
    source,
    file,
    primitive,
  }: {
    source: Source;
    file: FileFacts;
    primitive: boolean;
  }) {
    this.source = source;
    this.file = file;
    for (const edge of file.imports) this.paths.set(edge.specifier, edge.to);
    this.data = new DataBindings({ source, paths: this.paths, primitive });
  }

  markWorkspaceImports(scope: Scope) {
    for (const binding of scope.names.values()) {
      if (binding && this.origin(binding)) binding.workspace = true;
    }
  }

  workspaceImport(binding?: Binding | null): binding is Binding {
    return !!this.origin(binding);
  }

  isImportedJson(binding?: Binding | null) {
    return (this.origin(binding) ?? binding?.specifier)?.endsWith(".json") === true;
  }

  private origin(binding?: Binding | null) {
    return binding?.specifier ? (this.paths.get(binding.specifier) ?? null) : null;
  }

  private owner(start: number, at: Span) {
    if (this.file.language !== "python") return this.source.enclosing(start);
    const fn = this.file.symbols.findLast(
      (s) => s.shape === "def" && s.line <= at.line && at.line < s.line + s.lines,
    );
    return fn?.name ?? "<top>";
  }

  record(
    start: number,
    kind: OperationRef["kind"],
    target: string,
    callee: string | null,
    binding?: Binding | null,
    factory = false,
  ) {
    const at = this.source.at(start);
    const owner = this.owner(start, at);
    const targetPath = this.origin(binding);
    if (!targetPath && this.isImportedJson(binding))
      this.source.gap(start, "Unsupported external JSON invocation " + target);
    let symbol = null;
    if (binding?.specifier) symbol = binding.name === "*" ? "default" : binding.name;
    const site = { ...at, kind, target, callee, owner, targetPath, symbol, factory };
    this.sites.push(
      binding?.callback && binding.name.endsWith(".exec")
        ? { ...site, callback: binding.callback }
        : site,
    );
  }

  invoke(
    start: number,
    callee: string,
    binding?: Binding | null,
    forced?: OperationRef["kind"],
    factory = false,
  ) {
    const targetPath = this.origin(binding);
    let target = callee.replace(/^(?:globalThis|window|global)\./u, "");
    if (binding) {
      if (binding.typeOnly) return this.source.gap(start, "type-only invocation");
      const symbol = binding.name === "*" ? "default" : binding.name;
      target = targetPath ? targetPath + "#" + symbol : canonical(binding);
    }
    const origin = invocationOrigin(binding);
    const kind =
      targetPath || definedLocally(binding)
        ? "call"
        : classify({ target, origin, language: this.file.language });
    this.record(start, forced ?? kind, target, callee, binding, factory);
  }

  private localFacts(name: string, summary: ExportOrigin["summary"], specifier?: string | null) {
    if (specifier) return {};
    const sqlite = this.sqlite.get(name);
    if (sqlite?.length) return { sqlite };
    return summary ? { summary } : {};
  }

  expose(
    at: Span,
    localName: string,
    exportedName: string,
    binding?: Binding | null,
    type = false,
    summary?: ExportOrigin["summary"],
  ) {
    const sourcePath = this.origin(binding);
    const specifier = binding?.specifier;
    const sourceName = specifier ? binding.name : null;
    const typeOnly = type || !!binding?.typeOnly;

    this.exports.push({
      ...this.localFacts(localName, summary, specifier),
      path: at.path,
      line: at.line,
      column: at.column,
      ...(specifier && !sourcePath ? { sourceModule: specifier } : {}),
      ...(binding?.factory ? { factory: true } : {}),
      localName,
      exportedName,
      sourcePath,
      sourceName,
      wildcard: sourceName === "*",
      typeOnly,
    });
  }
}
