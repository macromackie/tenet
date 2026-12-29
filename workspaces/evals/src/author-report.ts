import type { RequestMetrics } from "./model.ts";

type Step = {
  seconds: number;
  exampleSeconds?: number;
  probeSeconds?: number;
  turn?: { metrics?: RequestMetrics };
};

// Count actual payloads, including rejected answers. Older traces have no request sizes.
export function authorReport(stages: { name?: string | undefined; steps?: Step[] }[]) {
  const steps = stages.flatMap((stage) => stage.steps ?? []);
  const requests = stages.flatMap(({ name, steps }) =>
    (steps ?? []).flatMap(({ turn }, index) =>
      turn?.metrics ? [{ ...turn.metrics, where: name ? ` in ${name}, turn ${index + 1}` : "" }] : [],
    ),
  );
  if (!requests.length) return [];

  const rules = new Map<string, number>();
  for (const request of requests)
    for (const rule of request.rules) rules.set(rule, (rules.get(rule) ?? 0) + 1);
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
  ];
}
