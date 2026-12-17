import type { CheckReport } from "../../check/index.ts";
import { clean } from "../renderer.ts";

type Why = CheckReport["rows"][number]["why"][number];
function change(w: Why) {
  if (!w.before && w.after) return "added";
  if (w.before && !w.after) return "removed";
  return "changed";
}
function specific(w: Why) {
  const key = w.key.replace(/^(?:head|base)\//u, "");
  if (!key || key.includes("b3:") || key.endsWith(" set")) return;
  switch (w.kind) {
    case "file":
      return key.replace(/^(?:ordinary|generated)\//u, "") + " " + change(w);
    case "policy":
      return "policy for " + key + " " + change(w);
    case "caller":
    case "implementation":
    case "generated input":
      return w.kind + " " + key + " " + change(w);
    default:
      return;
  }
}
function history(w: Why) {
  if (w.kind !== "history") return;
  if (w.detail === "Explicit --fresh") return "a fresh review was requested";
  if (w.detail === "Changed input identity") return "verification inputs changed";
  if (w.detail === "Previous inconclusive requires review")
    return "the previous review was inconclusive";
  if (w.detail.startsWith("Previous ")) return "the previous result needs review";
  if (w.detail.includes("Unresolved")) return "dependencies remain unresolved";
  return "no verified prior assessment is available";
}
function cause(why: readonly Why[]) {
  const changes = why.filter(
    (w) => w.kind !== "impact" && (w.before !== w.after || w.kind === "history"),
  );
  const details = new Set<string>();
  for (const w of changes) {
    const value = specific(w);
    if (value) details.add(value);
  }
  if (details.size) return [...details].slice(0, 3).join(", ");
  return changes.map(history).find(Boolean) ?? probeCause(changes) ?? otherCause(changes);
}
function probeCause(changes: readonly Why[]) {
  const probes = changes.filter((w) => w.kind === "probe" || w.kind === "tool inputs");
  const snapshot = changes.some(
    (w) => w.kind === "relation" && /\/(snapshot|widened)$/u.test(w.key),
  );
  if (snapshot && probes.length) return "the checked snapshot and probe inputs changed";
  if (snapshot) return "the checked snapshot changed";
  if (probes.length === 1 && probes[0]?.kind === "probe")
    return "the probe plan changed (one probe " + change(probes[0]) + ")";
  if (probes.length) return "probe inputs changed";
  return;
}
function otherCause(changes: readonly Why[]) {
  if (changes.some((w) => ["review", "model", "effort"].includes(w.kind)))
    return "review settings changed";
  if (changes.length) return "verification inputs changed";
  return;
}
export function reasons(r: CheckReport, lines: string[]) {
  const groups = new Map<string, string[]>();
  for (const row of r.rows) {
    if (row.state === "unchanged") {
      const reason = "✓ unchanged" + (row.since ? " since " + row.since : "");
      lines.push(clean(reason + "  " + row.id));
    } else if (r.previous && !r.replayedFrom && row.state !== "unaffected") {
      const summary = cause(row.why);
      if (summary)
        groups.getOrInsertComputed("Reopened because " + summary + ".", () => []).push(row.id);
    }
  }
  for (const [reason, ids] of groups) lines.push(clean(reason + "  " + ids.join(", ")));
}
