import type { CheckReport } from "../../check/index.ts";
import { clean, elapsed, fit } from "../renderer.ts";

function distinct({ gaps }: CheckReport) {
  // Example checks forward the underlying adapter's reason under their own receipt.
  const prefix =
    /^(?:Base: |(?:[\w-]+@\d+#[\w-]+|tsc|oxlint|oxfmt|ruff|ty|cargo|clippy|rustfmt) · )+/u;
  return new Set(gaps.map((gap) => gap.reason.replace(prefix, ""))).size;
}

export function totals(r: CheckReport) {
  const counts = { blocking: 0, new: 0, existing: 0, unknown: 0 };
  for (const finding of r.findings) {
    counts[finding.status]++;
    if (finding.blocking) counts.blocking++;
  }
  const findings = [
    counts.blocking + " blocking",
    counts.new + " new/regressed",
    counts.existing + " inherited",
    counts.unknown + " comparison unknown",
  ];
  const n = r.gaps.length;
  const gaps = n + (n === 1 ? " gap" : " gaps") + " (" + distinct(r) + " distinct)";
  const rows = r.counts.inconclusive;
  return [
    findings.join(" · "),
    rows + " inconclusive row" + (rows === 1 ? "" : "s") + " · " + gaps,
  ];
}

function dollars(value: number) {
  if (value > 0 && value < 0.0001) return "<$0.0001";
  return (
    "$" + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  );
}

function cost({ spend, diagnostics }: CheckReport) {
  const { actualUsd, uncertainUsd, uncertainTokens, usd } = spend;
  const peak = diagnostics?.peakPending?.usd;
  const amounts = [
    actualUsd === undefined ? dollars(usd) + " exposure" : dollars(actualUsd) + " actual",
  ];
  if (peak !== undefined) amounts.push(dollars(peak) + " peak pending");
  if (uncertainTokens || uncertainUsd) amounts.push(dollars(uncertainUsd) + " uncertain");
  return amounts;
}

function probeRate({ probes }: CheckReport) {
  const total = probes.hits + probes.launches;
  return total ? Math.round((100 * probes.hits) / total) + "%" : "n/a";
}

export function usage(r: CheckReport) {
  const { spend, diagnostics } = r;
  const tokens = spend.actualTokens ?? spend.tokens;
  const metrics = [
    elapsed(r.elapsedMs) + " wall",
    tokens.toLocaleString("en-US") + " tokens",
    probeRate(r) + " probe cache hits",
    ...cost(r),
  ];
  const details = [];
  if (diagnostics && !diagnostics.partial && tokens && diagnostics.cacheReadTokens <= tokens)
    details.push(
      Math.round((100 * diagnostics.cacheReadTokens) / tokens) + "% of tokens read from cache",
    );
  if (spend.reservedUsd !== undefined)
    details.push(dollars(spend.reservedUsd) + " cumulative reservations");
  if (diagnostics?.partial) details.push("Partial diagnostics");
  const lines = [metrics.join(" · ")];
  if (details.length) lines.push(details.join(" · "));
  return lines;
}

function turns(n: number) {
  return n === 1 ? "turn" : "turns";
}

export function health({ diagnostics, elapsedMs }: CheckReport): string[] {
  if (!diagnostics) return [];
  const { lengthTruncations, reportRejections, workerRetries, slowestWorker: worker } = diagnostics;
  const issues = [];
  if (lengthTruncations)
    issues.push(`${lengthTruncations} truncated ${turns(lengthTruncations)} (length)`);
  if (reportRejections && reportRejections >= 5)
    issues.push(reportRejections + " report rejections");
  if (workerRetries)
    issues.push(workerRetries === 1 ? "1 worker retry" : workerRetries + " worker retries");
  if (worker && worker.elapsedMs >= Math.max(30_000, elapsedMs / 2)) {
    const seconds = (worker.elapsedMs / 1000).toFixed(1);
    const name = clean(worker.batch) + " " + fit(worker.label, 60);
    issues.push(`slowest ${name} (${seconds}s, ${worker.turns} ${turns(worker.turns)})`);
  }
  return issues.length ? ["Health · " + issues.join(" · ")] : [];
}

type Diagnostics = NonNullable<CheckReport["diagnostics"]>;
function limit(
  dimension: NonNullable<Diagnostics["terminalDenial"]>["dimension"],
  limits: Diagnostics["effectiveLimits"],
) {
  if (!limits) return "";
  const caps = {
    usd: dollars(limits.maxUsd),
    tokens: limits.maxTokens.toLocaleString("en-US") + " tokens",
    deadline: elapsed(limits.maxWallMs) + " wall",
    calls: limits.maxCalls + " calls",
    spawns: limits.maxSpawns + " spawns",
    context: null,
  };
  return caps[dimension] ? " · limit " + caps[dimension] : "";
}

export function exhaustion({ diagnostics, complete, spend }: CheckReport) {
  if (!diagnostics) return [];
  const { terminalDenial: denial, effectiveLimits } = diagnostics;
  if (!denial || complete || denial.role === "rubric") return [];
  const labels = {
    tokens: "token budget exhausted",
    usd: "spend limit reached",
    calls: "call limit reached",
    spawns: "spawn limit reached",
    deadline: "deadline reached",
    context: "context limit reached",
  };
  const cap = limit(denial.dimension, effectiveLimits);
  const lines = [denial.role + " · " + labels[denial.dimension] + cap];
  if (
    denial.available &&
    denial.estimatedInput !== undefined &&
    effectiveLimits &&
    denial.dimension === "tokens"
  )
    lines.push(
      spend.tokens +
        " / " +
        effectiveLimits.maxTokens +
        " tokens · " +
        denial.available.tokens +
        " remaining at denial · " +
        denial.estimatedInput +
        " estimated input",
    );
  return lines;
}
