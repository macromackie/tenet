import type { Contract, View } from "../contracts/index.ts";
import type { PackageNode } from "../graph/index.ts";
import { moduleAt, sorted } from "./dependencies.ts";

export function footprint(
  view: View,
  path: string,
  owner: PackageNode | null,
  contracts: readonly Contract[],
  reverse: readonly string[],
): string[] {
  const files = [...reverse, ...contracts.map((contract) => contract.path)];
  if (owner) {
    files.push(owner.manifest);
    const { topology } = view.policy;
    const module = moduleAt(topology, path)?.name;
    for (const entry of owner.entries) {
      if (moduleAt(topology, entry)?.name === module) files.push(entry);
    }
  }
  return sorted(files.filter((file) => file !== path));
}

export function prioritizeEdits(files: readonly string[]) {
  const rank = (path: string) => {
    if (path.endsWith("/CONTRACT.md")) return 2;
    if (/\.(?:[cm]?[jt]sx?|py|rs)$/u.test(path)) return 0;
    return 1;
  };
  return files.toSorted((a, b) => rank(a) - rank(b));
}
