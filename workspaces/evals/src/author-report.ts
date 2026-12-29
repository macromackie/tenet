import type { RequestMetrics } from "./model.ts";
import type { Actions } from "./turn.ts";

type Step = {
  seconds: number;
  exampleSeconds?: number;
  probeSeconds?: number;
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
  let lookupSummary = "";
  for (const { name, steps = [] } of stages) {
    const seen = new Set<string>();
    let lookups = 0;
    for (const [index, { turn }] of steps.entries()) {
      const { read = [], search = [] } = turn?.answer ?? {};
      if (read.length || search.length) lookups++;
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
  const size = ({ chars }: RequestMetrics) => chars.skill + chars.contracts;
  const peak = requests.reduce((a, b) => (size(a) >= size(b) ? a : b));
  const mean = (key: keyof RequestMetrics["chars"]) => Math.round(sum((m) => m.chars[key]) / requests.length);
  return [
    `  Author calls measured ${requests.length}/${steps.length}. Model ${sum((m) => m.seconds).toFixed(1)}s, after-edit checks ${seconds((s) => s.exampleSeconds)}s, probes ${seconds((s) => s.probeSeconds)}s.`,
    `  Mean characters per call ${mean("total")} including skill ${mean("skill")}, contracts ${mean("contracts")}, excerpts ${mean("excerpts")}, feedback ${mean("feedback")}.`,
    ...(size(peak) ? [`  Peak skill and contracts ${size(peak)} characters${peak.where}.`] : []),
    ...(frequency ? [`  Rules sent to the author: ${frequency}.`] : []),
    ...(reads ? [`  Requests to open contracts: ${reads}. Repeats within an attempt: ${repeated}.`] : []),
    ...(lookupSummary ? [lookupSummary] : []),
  ];
}
