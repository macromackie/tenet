import type { Scope } from "../syntax/scopes.ts";
import type { Operations } from "./operation-log.ts";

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
  scope: Scope;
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
  for (const match of later.matchAll(/\w+/gu)) {
    if (match[0] !== name) continue;
    const after = later.slice(match.index + name.length).trimStart();
    const before = later.slice(0, match.index).trimEnd();
    if (!dataUse(before, after)) return false;
  }
  return true;
}

function dataUse(before: string, after: string) {
  if (after.startsWith("(")) return false;
  return (
    after.startsWith("[") ||
    after.startsWith("==") ||
    after.startsWith("and ") ||
    /\b(?:in|for)\s*$/u.test(before) ||
    /\b(?:sorted|len)\($/u.test(before) ||
    (/\breturn \{.*:$/u.test(before) && /^[,}]/u.test(after))
  );
}
