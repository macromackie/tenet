import type { Fact } from "./dependencies.ts";
import type { Why } from "./evidence.ts";
export function order(a: Fact, b: Fact) {
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  return a.key === b.key ? 0 : a.key < b.key ? -1 : 1;
}
export function reason(detail: string, kind = "history", key = "prior"): Why {
  return { kind, key, detail, before: null, after: null };
}
export function delta(before: readonly Fact[], after: readonly Fact[]) {
  const changes: Why[] = [];
  let i = 0,
    j = 0;
  while (i < before.length || j < after.length) {
    const left = before[i],
      right = after[j];
    const compare = left && right ? order(left, right) : left ? -1 : 1;
    const a = compare <= 0 ? before[i++] : undefined;
    const b = compare >= 0 ? after[j++] : undefined;
    explain(changes, a, b);
  }
  return changes;
}

function explain(changes: Why[], a?: Fact, b?: Fact) {
  const fact = a ?? b;
  if (!fact || a?.value === b?.value) return;
  const { kind, key } = fact;
  const action = actionOf(a, b);
  const label = labelFor(kind);
  const path = key.replace(/^(base|head)\//u, "").replace(/\p{Cc}/gu, " ");
  changes.push({
    kind,
    key,
    before: a?.value ?? null,
    after: b?.value ?? null,
    detail: label + " " + action + " · " + path,
  });
}
function actionOf(a?: Fact, b?: Fact) {
  return !a ? "added" : !b ? "removed" : "changed";
}

function labelFor(kind: string) {
  return kind === "policy" ? "policy including shared Rules" : kind;
}
