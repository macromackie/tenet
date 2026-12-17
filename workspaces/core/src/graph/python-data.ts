import type { Operations } from "./operations.ts";
export function indexedData({
  log,
  start,
  name,
  value,
  code,
  scope,
}: {
  log: Operations;
  start: number;
  name: string;
  value: string;
  code: string;
  scope: import("./scopes.ts").Scope;
}) {
  if (!scope.parent || !log.primitive) return false;
  if (/^\{.*\}$|^\d+ if .* else \d+$|^sorted\(.*\)$/u.test(value)) return true;
  const line = log.source.at(start).line;
  const fn = log.file.symbols.findLast(
    (s) => s.shape === "def" && s.line < line && line < s.line + s.lines,
  );
  if (!fn) return false;
  const later = code.slice(code.indexOf("=", start) + 1, log.source.starts[fn.line + fn.lines - 1]);
  return dataUses({ later, name });
}
function dataUses({ later, name }: { later: string; name: string }) {
  const references = new RegExp("\\b" + name + "\\b", "gu");
  for (const match of later.matchAll(references)) {
    const after = later.slice(match.index + name.length).trimStart();
    const before = later.slice(0, match.index).trimEnd();
    if (after.startsWith("(")) return false;
    if (after.startsWith("[") || after.startsWith("==") || after.startsWith("and ")) continue;
    if (
      /\b(?:in|for)\s*$/u.test(before) ||
      /\b(?:sorted|len)\($/u.test(before) ||
      (/\breturn \{.*:$/u.test(before) && /^[,}]/u.test(after))
    )
      continue;
    return false;
  }
  return true;
}
