import type * as Oxc from "oxc-parser";
import type { FileFacts } from "../syntax/file-schema.ts";
import { exportName } from "../syntax/ts-declarations.ts";

type Site = { start: number; local?: string; exported?: string; namespace?: boolean };
type Route = {
  named: Map<string, Site[]>;
  namespaces: { name: string; start: number }[];
  stars: { start: number; unsupported: boolean }[];
};
function route(): Route {
  return { named: new Map(), namespaces: [], stars: [] };
}

function addImports(target: Route, node: Oxc.ImportDeclaration) {
  for (const spec of node.specifiers) {
    const { name: local, start } = spec.local;
    if (spec.type === "ImportNamespaceSpecifier") {
      target.namespaces.push({ name: local, start });
      continue;
    }
    const imported = spec.type === "ImportSpecifier" ? spec.imported : spec.local;
    const name = spec.type === "ImportSpecifier" ? exportName(spec.imported) : "default";
    target.named.getOrInsertComputed(name, () => []).push({ local, start: imported.start });
  }
}

function exportsOf(body: Oxc.Program["body"]) {
  const aliases = new Map<string, Site[]>();
  const publicNames = new Map<string, string[]>();
  function alias(name: string, exported: string, start: number, forward = true) {
    publicNames.getOrInsertComputed(name, () => []).push(exported);
    if (forward) aliases.getOrInsertComputed(name, () => []).push({ start, exported });
  }
  for (const node of body) {
    if (node.type === "ExportDefaultDeclaration") {
      const decl = node.declaration;
      if (decl.type === "Identifier") alias(decl.name, "default", node.start);
      else if ("id" in decl && decl.id) alias(decl.id.name, "default", node.start, false);
    }
    if (node.type === "ExportNamedDeclaration" && !node.source)
      for (const spec of node.specifiers)
        alias(exportName(spec.local), exportName(spec.exported), spec.start);
  }
  return { aliases, publicNames };
}

function addExport(target: Route, node: Oxc.ExportNamedDeclaration | Oxc.ExportAllDeclaration) {
  if (node.type === "ExportAllDeclaration")
    target.stars.push({ start: node.start, unsupported: !!node.exported });
  else
    for (const spec of node.specifiers)
      target.named
        .getOrInsertComputed(exportName(spec.local), () => [])
        .push({ start: spec.local.start, exported: exportName(spec.exported) });
}

function dependency(node: Oxc.Statement) {
  return (
    node.type === "ImportDeclaration" ||
    node.type === "ExportNamedDeclaration" ||
    node.type === "ExportAllDeclaration"
  );
}

export function staticIndex(file: FileFacts, program: Oxc.Program | null) {
  const targets = new Map<string, string | null>();
  for (const edge of file.imports) targets.getOrInsert(edge.specifier, edge.to);
  const routes = new Map<string, Route>();
  let forwarded = false;
  const body = program?.body ?? [];
  const { aliases, publicNames } = exportsOf(body);
  for (const node of body) {
    if (!dependency(node)) continue;
    const path = node.source && targets.get(node.source.value);
    if (!path) continue;
    const target = routes.getOrInsertComputed(path, route);
    if (node.type === "ImportDeclaration") {
      addImports(target, node);
      if (aliases.size) forwarded = true;
      continue;
    }
    forwarded = true;
    addExport(target, node);
  }
  return { routes, targets, aliases, publicNames, forwarded };
}

type Index = ReturnType<typeof staticIndex>;
function sites(index: Index, names: Names) {
  const found: Site[] = [];
  for (const [path, target] of index.routes) {
    const remote = names.get(path);
    if (!remote) continue;
    for (const name of remote) {
      const entries = target.named.get(name);
      if (entries) found.push(...entries);
      for (const ns of target.namespaces)
        found.push({ local: ns.name + "." + name, start: ns.start, namespace: true });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export function staticBindings(index: Index, names: Names) {
  const local = new Set<string>();
  const refs = new Set<number>();
  for (const site of sites(index, names)) {
    if (site.local !== undefined) local.add(site.local);
    if (!site.namespace) refs.add(site.start);
  }
  return { local, refs };
}

function unsupported(names: Set<string>, named: Map<string, Site[]>) {
  for (const key of names) {
    for (let i = key.indexOf("."); i >= 0; i = key.indexOf(".", i + 1)) {
      const prefix = key.slice(0, i);
      if (!names.has(prefix) && named.get(prefix)?.some((site) => site.exported !== undefined))
        return true;
    }
  }
  return false;
}

function stars(index: Index, names: Names, exposed: Site[], gap: () => void) {
  for (const [path, target] of index.routes) {
    const remote = names.get(path);
    if (!remote) continue;
    if (unsupported(remote, target.named)) gap();
    for (const star of target.stars) {
      if (star.unsupported) {
        gap();
        continue;
      }
      for (const name of remote)
        if (name !== "default") exposed.push({ start: star.start, exported: name });
    }
  }
}

export function reexports(index: Index, names: Names, path: string, gaps: string[]) {
  const exposed: Site[] = [];
  const local = new Set<string>();
  function gap() {
    gaps.push(path + ": unsupported namespace re-export");
  }
  for (const site of sites(index, names)) {
    if (site.exported !== undefined) exposed.push(site);
    if (site.local !== undefined) local.add(site.local);
  }
  for (const name of local) {
    const aliases = index.aliases.get(name);
    if (aliases) exposed.push(...aliases);
  }
  if (unsupported(local, index.aliases)) gap();
  stars(index, names, exposed, gap);
  const result = new Set<string>();
  for (const site of exposed.sort((a, b) => a.start - b.start))
    if (site.exported !== undefined) result.add(site.exported);
  return result;
}

export type Names = Map<string, Set<string>>;
