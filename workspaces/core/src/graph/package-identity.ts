import type { PackageNode, PackageKey } from "./model.ts";
import { within } from "./inputs.ts";

export function ecosystemOf(path: string): PackageKey["ecosystem"] {
  if (/(?:\.rs|(?:^|\/)Cargo\.toml)$/u.test(path)) return "cargo";
  if (/(?:\.pyi?|(?:^|\/)pyproject\.toml)$/u.test(path)) return "python";
  return "node";
}

export function packageOwner(packages: readonly PackageNode[], path: string) {
  const ecosystem = ecosystemOf(path);
  let owner: PackageNode | null = null;
  for (const pkg of packages) {
    if (pkg.manifest === path) return pkg;
    if (pkg.ecosystem !== ecosystem || !within(pkg.root, path)) continue;
    if (!owner || owner.root === "." || pkg.root.length > owner.root.length) owner = pkg;
  }
  return owner;
}

export function packageMatches(packages: readonly PackageNode[], name: string) {
  const exact = packages.filter((p) => p.id === name);
  if (exact.length) return exact;
  const roots = packages.filter((p) => p.root === name);
  if (roots.length) return roots;
  return packages.filter((p) => p.id.endsWith("/" + name));
}
