import type { ExportOrigin, FileOperations } from "../../graph/index.ts";
import type { Inspection } from "../inspection.ts";

export function forwarding(files: Iterable<FileOperations>) {
  const index = new Map<string, ExportOrigin[]>();
  for (const file of files) {
    for (const origin of file.exports) {
      if (!origin.sourcePath || origin.typeOnly) continue;
      index.getOrInsertComputed(origin.sourcePath, () => []).push(origin);
    }
  }
  return index;
}

function forwardedName(origin: ExportOrigin, name: string) {
  if (origin.exportedName === "*")
    return name === "default" || name.startsWith("default.") ? null : name;
  if (origin.wildcard) return origin.exportedName + "." + name;
  const source = origin.sourceName;
  if (!source) return null;
  if (source === name || name.startsWith(source + "."))
    return origin.exportedName + name.slice(source.length);
  return null;
}

export function leaks(
  check: Inspection,
  raw: FileOperations,
  index: ReturnType<typeof forwarding>,
) {
  const pending = raw.exports
    .filter((e) => !e.typeOnly)
    .map((e) => ({ path: raw.path, name: e.exportedName, chain: new Set<ExportOrigin>() }));
  const visited = new Map<string, Set<string>>();
  const reported = new Set<string>();
  for (const { path, name, chain } of pending) {
    const names = visited.getOrInsertComputed(path, () => new Set<string>());
    if (names.has(name)) continue;
    names.add(name);
    for (const origin of index.get(path) ?? []) {
      const next = forwardedName(origin, name);
      if (!next) continue;
      const key = origin.path + "#" + next;
      if (reported.has(key)) continue;
      reported.add(key);
      if (chain.has(origin)) {
        check.limitation("Unresolved aggregate export " + key);
        continue;
      }
      pending.push({ path: origin.path, name: next, chain: new Set(chain).add(origin) });
      check.fail(
        origin,
        "Public re-export of " + raw.path + " as " + next,
        "Callers can bypass the safe entry.",
        raw.path + "#" + next,
      );
    }
  }
}
