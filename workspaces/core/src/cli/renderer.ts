import type { ChecklistDoc, ChecklistRow } from "../check/index.ts";
export function clean(s: string) {
  return Bun.stripANSI(s)
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replaceAll("::", "∶∶")
    .replaceAll("##[", "＃＃[");
}
export function fit(text: string, width: number) {
  const line = clean(text);
  if (Bun.stringWidth(line) <= width) return line;
  let s = "";
  for (const { segment } of new Intl.Segmenter().segment(line)) {
    if (Bun.stringWidth(s + segment) + 1 > width) break;
    s += segment;
  }
  return s + "…";
}
export function elapsed(ms: number) {
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    two(Math.floor(ms / 60000)) +
    ":" +
    two(Math.floor(ms / 1000) % 60) +
    "." +
    (Math.floor(ms / 100) % 10)
  );
}
export function counts(rows: readonly ChecklistRow[]) {
  const count = { unchanged: 0, passed: 0, failed: 0, checking: 0, unaffected: 0, inconclusive: 0 };
  for (const r of rows) {
    if (r.state === "fail") count.failed++;
    else if (r.state === "pass") count.passed++;
    else if (r.state === "pending" || r.state === "running") count.checking++;
    else count[r.state]++;
  }
  return Object.entries(count)
    .map(([name, n]) => n + " " + name)
    .join(" · ");
}
export function diagnostic(d: ChecklistDoc) {
  return d.findings
    .filter((f) => f.blocking)
    .map((f) => {
      const l = f.location;
      return {
        id: f.id,
        line: clean(
          "FAIL  " +
            d.run +
            "/" +
            f.id +
            "  " +
            (l ? l.path + ":" + l.line + "  " : "") +
            f.observed,
        ),
      };
    });
}
export function frame(d: ChecklistDoc, ms: number, width: number, height: number) {
  const { rows, activity: a } = d;
  const n = rows.filter((r) => r.settled).length;
  const size = Math.max(1, Math.min(26, width - 16));
  const done = Math.floor((n * size) / Math.max(1, rows.length));
  const pending = a.targets.filter((t) => !d.settledProbes.some((p) => p.target === t));
  const active = d.batches.filter((b) => b.status === "assigned" || b.status === "reported");
  const lines = [
    d.run + "  " + elapsed(ms) + "  " + a.scope + " against " + a.comparison,
    n + "/" + rows.length + "  " + "━".repeat(done) + "─".repeat(size - done),
    counts(rows),
  ];
  lines.push(...diagnostic(d).map((f) => f.line));
  lines.push(
    active.length +
      " workers · " +
      pending.length +
      " pending probes · $" +
      a.spend.usd.toFixed(2) +
      " / $" +
      a.maxUsd +
      " · " +
      a.spend.tokens +
      "/" +
      a.maxTokens +
      " tokens",
  );
  for (const b of active) {
    const names = b.parts.map((p) => d.claims.find((x) => x.id === p.claim)?.clause);
    lines.push(b.worker + "  " + b.role + "  " + b.status + "  " + names.join(", "));
  }
  const running = rows.filter((r) => r.activity && !r.settled);
  const packs = new Set<string>();
  for (const row of running) {
    if (row.kind === "standard") packs.add(row.id.split("#")[0] ?? row.id);
    else lines.push("  " + row.activity + "  " + row.id);
  }
  if (packs.size) lines.push("  Checking  " + [...packs].join(", "));
  if (!active.length && n < rows.length)
    lines.push(pending.length ? "Waiting for probes" : "Resolving checklist");
  return lines
    .slice(0, Math.max(1, height - 1))
    .map((line) => fit(line, width))
    .join("\n");
}
