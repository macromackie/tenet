import type { RequestMetrics } from "./model.ts";
import { type Actions, type Receipt, rerun } from "./turn.ts";

type Step = Partial<Receipt> & {
  seconds: number;
  reopenedLines?: number;
  turn?: { metrics?: RequestMetrics; answer?: Actions };
};

// Count actual payloads, including rejected answers. Older traces have no request sizes.
export function authorReport(stages: { name?: string | undefined; steps?: Step[] }[]) {
  const steps = stages.flatMap((stage) => stage.steps ?? []);
  const requests: (RequestMetrics & { where: string })[] = [];
  const rules = new Map<string, number>();
  let reads = 0;
  let repeated = 0;
  let mostLookups = 0;
  let mostReopened = 0;
  let reopenedSummary = "";
  let lookupSummary = "";
  let lookupOnly = 0;
  let beforeProbe = 0;
  let firstProbes = 0;
  let withLookup = 0;
  let withReview = 0;
  let verifyOnly = 0;
  for (const { name, steps = [] } of stages) {
    const seen = new Set<string>();
    let lookups = 0;
    const firstProbe = steps.findIndex((s) => s.probe);
    if (firstProbe >= 0) firstProbes++;
    for (const [index, { turn, probe }] of steps.entries()) {
      const { read = [], search = [], edits, verify, ...actions } = turn?.answer ?? {};
      const lookup = read.length || search.length;
      const other = probe || edits?.length || Object.values(actions).some(Boolean);
      if (verify && !lookup && !other) verifyOnly++;
      if (index === firstProbe && verify) withReview++;
      if (lookup) {
        lookups++;
        if (index === firstProbe) withLookup++;
        if (!verify && !other) {
          lookupOnly++;
          if (index < firstProbe) beforeProbe++;
        }
      }
      if (!turn?.metrics) continue;
      requests.push({ ...turn.metrics, where: name ? ` in ${name}, turn ${index + 1}` : "" });
      for (const rule of turn.metrics.rules) rules.set(rule, (rules.get(rule) ?? 0) + 1);
      for (const path of read) {
        const [rule] = path.split(":");
        if (!rule || !turn.metrics.rules.includes(rule)) continue;
        reads++;
        if (seen.has(rule)) repeated++;
        seen.add(rule);
      }
    }
    const reopened = steps.reduce((sum, step) => sum + (step.reopenedLines ?? 0), 0);
    if (reopened > mostReopened) {
      mostReopened = reopened;
      const edit = steps.findIndex((step) => step.applied?.length);
      const when =
        edit < 0 ? `No edit in ${steps.length} turns` : `First edit on turn ${edit + 1} of ${steps.length}`;
      reopenedSummary = `  Most lines reopened after leaving view: ${reopened}${name ? " in " + name : ""}. ${when}.`;
    }
    if (lookups > mostLookups) {
      mostLookups = lookups;
      lookupSummary = `  Most turns reading or searching: ${lookups}/${steps.length}${name ? " in " + name : ""}.`;
    }
  }
  if (!requests.length) return [];

  const frequency = [...rules].map(([path, count]) => `${path} ×${count}`).join(", ");
  const sum = (get: (m: RequestMetrics) => number) => requests.reduce((n, m) => n + get(m), 0);
  const seconds = (get: (s: Step) => number | undefined) =>
    steps.reduce((n, s) => n + (get(s) ?? 0), 0).toFixed(1);
  function peak(label: string, size: (chars: RequestMetrics["chars"]) => number) {
    const largest = requests.reduce((a, b) => (size(a.chars) >= size(b.chars) ? a : b));
    const count = size(largest.chars);
    return count ? [`  Peak ${label} ${count} characters${largest.where}.`] : [];
  }
  const mean = (key: keyof RequestMetrics["chars"]) => Math.round(sum((m) => m.chars[key]) / requests.length);
  const rejected = steps.filter((s) => s.editRejected);
  const lost = rejected.reduce((sum, step) => sum + step.seconds, 0);
  const probes = firstProbes
    ? [
        `  Of ${firstProbes} first probes, ${withLookup} included a lookup and ${withReview} requested review.`,
      ]
    : [];
  const edits = steps.filter((s) => s.applied?.length);
  const reruns = edits.filter((s) => s.probe && s.turn?.answer?.probe?.trim() === rerun);
  return [
    `  Author calls measured ${requests.length}/${steps.length}. Model ${sum((m) => m.seconds).toFixed(1)}s, after-edit checks ${seconds((s) => s.exampleSeconds)}s, probes ${seconds((s) => s.probeSeconds)}s.`,
    ...(edits.length
      ? [`  Authors reran a saved probe on ${reruns.length}/${edits.length} turns that changed files.`]
      : []),
    ...(rejected.length ? [`  Turns with rejected edits: ${rejected.length} (${lost.toFixed(1)}s).`] : []),
    `  Mean characters per call ${mean("total")} including skill ${mean("skill")}, contracts ${mean("contracts")}, excerpts ${mean("excerpts")}, feedback ${mean("feedback")}.`,
    ...peak("skill and contracts", (c) => c.skill + c.contracts),
    ...peak("file list", (c) => c.paths ?? 0),
    ...peak("diff", (c) => c.changes ?? 0),
    ...(frequency ? [`  Rules sent to the author: ${frequency}.`] : []),
    ...(reads ? [`  Requests to open contracts: ${reads}. Repeats within an attempt: ${repeated}.`] : []),
    ...(lookupSummary ? [lookupSummary] : []),
    ...(reopenedSummary ? [reopenedSummary] : []),
    `  Turns requesting only lookups: ${lookupOnly} (${beforeProbe} before a first probe). Only review: ${verifyOnly}.`,
    ...probes,
  ];
}
