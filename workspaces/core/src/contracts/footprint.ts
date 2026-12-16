import type { Contract } from "./policy.ts";
import type { View } from "./project.ts";
import type { PackageNode } from "../graph/index.ts";
import { moduleAt, sorted } from "./guide.ts";

export function footprint(
  view: View,
  path: string,
  owner: PackageNode | null,
  contracts: readonly Contract[],
  reverse: readonly string[],
): string[] {
  const files = [...reverse, ...contracts.map((contract) => contract.path)];
  for (const contract of contracts) files.push(...declaredFiles(contract));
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

function declaredFiles({ entries }: Contract) {
  if (!entries) return [];
  return [...(entries.runtime ?? []), ...(entries.external ?? []), ...(entries.build ?? [])];
}
