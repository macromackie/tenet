import { posix } from "node:path";
import type { Snapshot } from "./model.ts";
import type { Manifest } from "./manifest.ts";

export type Alias = { readonly target: string; readonly directory: boolean };
type Links = ReadonlyMap<string, Alias>;
const tables = new WeakMap<Manifest, Links>();
export function register(manifest: Manifest, links: Links) {
  tables.set(manifest, links);
}

export function alias(view: Snapshot, path: string) {
  return tables.get(view.manifest)?.get(path);
}

// Expand one component at a time so an intermediate link cannot hide a cycle or a missing file.
export function resolveTarget(path: string, targets: ReadonlyMap<string, string>) {
  const visited = new Set<string>();
  let parts = path.split("/").reverse();
  let current = ".";
  while (parts.length) {
    const name = parts.pop();
    if (!name) return;
    current = current === "." ? name : current + "/" + name;
    const target = targets.get(current);
    if (!target) continue;
    if (visited.has(current) || visited.size >= 40) return;
    visited.add(current);
    parts = [...parts, ...target.split("/").reverse()];
    current = ".";
  }
  return current;
}

export function canonical(path: string, links: Links) {
  if (!links.size) return path;
  let current = ".";
  for (const part of path.split("/")) {
    if (!part || part === "." || part === "..") return path;
    const next: string = current === "." ? part : current + "/" + part;
    const link = links.get(next);
    current = link?.directory ? link.target : next;
  }
  return current;
}

export function canonicalPath(view: Snapshot, path: string) {
  const links = tables.get(view.manifest);
  return links ? canonical(path, links) : path;
}

function named(pattern: string, path: string) {
  return (
    pattern === path ||
    pattern.startsWith(path + "/") ||
    pattern.startsWith(posix.dirname(path) + "/")
  );
}

// Broad discovery stays canonical. A literal directory prefix can select the visible aliases.
export function explicitMatches(
  links: Links,
  paths: readonly string[],
  pattern: string,
  glob: Bun.Glob,
) {
  const matches: string[] = [];
  if (!links.size) return matches;
  for (const [path, link] of links) {
    if (!link.directory) continue;
    if (!named(pattern, path)) continue;
    if (glob.match(path)) matches.push(path);
    if (!pattern.includes("/")) continue;
    for (const file of paths) {
      if (!file.startsWith(link.target + "/")) continue;
      const visible = path + file.slice(link.target.length);
      if (glob.match(visible)) matches.push(visible);
    }
  }
  return matches;
}

export function directoryAliases(view: Snapshot, cwd: string) {
  const paths: string[] = [];
  for (const [path, link] of tables.get(view.manifest) ?? [])
    if (link.directory && (cwd === "." || path.startsWith(cwd + "/"))) paths.push(path);
  return paths.sort();
}

export function aliasChanges(view: Snapshot) {
  const links = tables.get(view.manifest);
  return (change: { path: string; from?: string }) => {
    if (!links?.size) return false;
    for (const path of [change.from, change.path]) {
      if (!path) continue;
      if (links.has(path)) return true;
      for (const { target } of links.values())
        if (path === target || path.startsWith(target + "/")) return true;
    }
    return false;
  };
}

export function listing(
  children: ReadonlyMap<string, ReadonlySet<string>>,
  links: Links,
  dir: string,
) {
  const target = canonical(dir, links);
  const paths = [...(children.get(target) ?? [])].sort();
  return target === dir ? paths : paths.map((path) => posix.join(dir, posix.basename(path)));
}
