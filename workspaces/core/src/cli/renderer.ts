import { reduce, type ChecklistDoc } from "../check/index.ts";
export function clean(text: string) {
  return Bun.stripANSI(text)
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replaceAll("::", "∶∶")
    .replaceAll("##[", "＃＃[");
}
export function fit(text: string, width: number) {
  const line = clean(text);
  if (Bun.stringWidth(line) <= width) return line;
  let prefix = "";
  for (const { segment } of new Intl.Segmenter().segment(line)) {
    if (Bun.stringWidth(prefix + segment) + 1 > width) break;
    prefix += segment;
  }
  return prefix + "…";
}
export function elapsed(ms: number) {
  function two(value: number) {
    return String(value).padStart(2, "0");
  }
  return (
    two(Math.floor(ms / 60000)) +
    ":" +
    two(Math.floor(ms / 1000) % 60) +
    "." +
    (Math.floor(ms / 100) % 10)
  );
}
export function counts(rows: ChecklistDoc["rows"]) {
  const count = { unchanged: 0, passed: 0, failed: 0, checking: 0, unaffected: 0, inconclusive: 0 };
  for (const row of rows) {
    if (row.state === "fail") count.failed++;
    else if (row.state === "pass") count.passed++;
    else if (row.state === "pending" || row.state === "running") count.checking++;
    else count[row.state]++;
  }
  return Object.entries(count)
    .map(([name, total]) => total + " " + name)
    .join(" · ");
}
export function diagnostic(checklist: ChecklistDoc) {
  return checklist.findings
    .filter((finding) => finding.blocking)
    .map(({ id, location, observed }) => {
      const at = location ? location.path + ":" + location.line + "  " : "";
      return { id, line: clean("FAIL  " + checklist.run + "/" + id + "  " + at + observed) };
    });
}

function progressBar({ settled, total, width }: { settled: number; total: number; width: number }) {
  const size = Math.max(1, Math.min(26, width - 16));
  const filled = Math.floor((settled * size) / Math.max(1, total));
  return settled + "/" + total + "  " + "━".repeat(filled) + "─".repeat(size - filled);
}

function budget({ spend, maxUsd, maxTokens }: ChecklistDoc["activity"]) {
  const cost = "$" + spend.usd.toFixed(2) + " / $" + maxUsd;
  return "Exposure " + cost + " · " + spend.tokens + "/" + maxTokens + " tokens";
}

type FrameRequest = { checklist: ChecklistDoc; elapsedMs: number; width: number };
function frameLines({ checklist, elapsedMs, width }: FrameRequest) {
  const { rows, activity, run } = checklist;
  const settled = rows.filter((row) => row.settled).length;
  const pending = reduce.pendingRequiredTargets(checklist);
  const active = checklist.batches.filter(
    (batch) => batch.status === "assigned" || batch.status === "reported",
  );
  const lines = [
    run + "  " + elapsed(elapsedMs) + "  " + activity.scope + " against " + activity.comparison,
    progressBar({ settled, total: rows.length, width }),
    counts(rows),
    ...diagnostic(checklist).map((finding) => finding.line),
    active.length + " workers · " + pending.length + " pending probes · " + budget(activity),
  ];
  if (active.length) {
    const clauses = new Map(checklist.claims.map((claim) => [claim.id, claim.clause]));
    for (const batch of active) {
      const names = batch.parts.map((part) => clauses.get(part.claim));
      lines.push(batch.worker + "  " + batch.role + "  " + batch.status + "  " + names.join(", "));
    }
  }
  const running = rows.filter((row) => row.activity && !row.settled);
  const packs = new Set<string>();
  for (const row of running) {
    if (row.kind === "standard") packs.add(row.id.split("#")[0] ?? row.id);
    else lines.push("  " + row.activity + "  " + row.id);
  }
  if (packs.size) lines.push("  Checking  " + [...packs].join(", "));
  if (!active.length && settled < rows.length)
    lines.push(pending.length ? "Waiting for probes" : "Resolving checklist");
  return lines;
}

type FrameArgs = [checklist: ChecklistDoc, elapsedMs: number, width: number, height: number];
export function frame(...[checklist, elapsedMs, width, height]: FrameArgs) {
  return frameLines({ checklist, elapsedMs, width })
    .slice(0, Math.max(1, height - 1))
    .map((line) => fit(line, width))
    .join("\n");
}
