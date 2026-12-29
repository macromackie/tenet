import { isDeepStrictEqual } from "node:util";
import { bundleReport, type BundleTrial, diagnosticLabels, pairedTime, timing, totals } from "../report.ts";
import { type Arm, arms } from "../sessions.ts";
import { receipt } from "../turn.ts";
import type { Pair } from "./experiment.ts";

function tally(deltas: number[]) {
  const wins = deltas.filter((d) => d > 0).length;
  const losses = deltas.filter((d) => d < 0).length;
  return { wins, losses, text: `wins ${wins}, losses ${losses}, ties ${deltas.length - wins - losses}` };
}

type Trial = BundleTrial &
  Record<Arm, { first: { checks: Pair["draft"]["checks"] } }> & {
    frozen: boolean;
    captured: boolean;
    partial: boolean;
    draft?: Pick<Pair["draft"], "changes" | "checks" | "seconds" | "steps" | "done"> | undefined;
  };

function startingPoint({ draft, partial, frozen, captured }: Trial) {
  if (!draft) return "Original code";
  if (!Object.keys(draft.changes).length) return "Empty";
  if (draft.checks.correct) return "Working";
  if (partial) return "Partial repair";
  if (frozen && !captured) return "Supplied faulty draft";
  const { probe, next } = receipt(draft.steps) ?? {};
  const example = draft.steps.at(-1)?.example ?? draft.checks.example;
  if (!example.ok || probe?.ok === false) return "Failing check";
  const ready = captured ? next === "finish" || next === "test" : draft.done;
  if (!ready) return "Unfinished";
  return probe?.ok ? "Hidden failure" : "Faulty, untested";
}

export function sessionReport(trials: Trial[]) {
  return bundleReport(trials, draftReport);
}

function draftReport(rows: Trial[]) {
  const drafts = rows.filter((r) => r.draft);
  if (!drafts.length) return [];
  const lines = [];
  const groups = Object.groupBy(drafts, startingPoint);
  for (const [label, group] of Object.entries(groups)) {
    const count = (arm: Arm) => group.filter((r) => r[arm].first.passed).length;
    lines.push(
      `${label}. Unaided verified ${count("alone")}/${group.length}, Tenet ${count("tenet")}/${group.length}.`,
    );
  }
  const working = groups.Working ?? [];
  const faulty = drafts.filter(
    (r) => r.draft && Object.keys(r.draft.changes).length && !r.draft.checks.correct,
  );
  lines.push("Repairs and regressions include unfinished work and exclude empty drafts.");
  for (const arm of arms) {
    const fixed = faulty.filter((r) => r[arm].first.checks.correct).length;
    const broke = working.filter((r) => !r[arm].first.checks.correct).length;
    lines.push(`  ${arm}. Repairs ${fixed}, regressions ${broke}.`);
  }

  const captures = drafts.flatMap((r) => (r.captured && r.draft ? r.draft.seconds : []));
  if (captures.length) lines.push(`Shared drafting, timed separately. ${timing(captures)}.`);
  if (working.length) lines.push(pairedTime("Working drafts", working));
  const planned = working.filter(({ captured, draft }) => {
    const last = draft?.steps.at(-1);
    return captured && last?.example.ok && last.turn.answer?.next === "test" && !last.probe;
  });
  if (planned.length) lines.push(pairedTime("Planned test", planned));
  const waiting = working.filter((r) => r.tenet.first.openingWaitSeconds !== undefined);
  if (waiting.length) lines.push(pairedTime("No test left to write", waiting));
  return lines;
}

function results(label: string, pairs: Pair[], arm: "alone" | "assisted") {
  const { times, passed, spending } = totals(
    pairs.map((p) => ({ first: p.draft, next: p[arm], passed: p[arm].passed })),
    "completion",
  );
  const unfinished = pairs.filter((p) => p[arm].stop !== "finished").length;
  const faulty = pairs.filter((p) => p.draft.stop === "finished" && !p.draft.checks.correct);
  const good = pairs.filter((p) => p.draft.passed);
  const repaired = faulty.filter((p) => p[arm].passed).length;
  const harmed = good.filter((p) => !p[arm].checks.correct).length;
  const correct = pairs.filter((p) => p[arm].checks.correct).length;
  const failures = pairs.filter((p) => !p[arm].checks.preserved.ok).length;
  const lines = [
    `${label} passed ${passed}/${pairs.length}, ${unfinished} unfinished. ${timing(times)}, ${spending}`,
    `  Checks passed on ${correct}/${pairs.length} including unfinished work. ` +
      (faulty.length ? `Repaired ${repaired}/${faulty.length} finished drafts that failed checks. ` : "") +
      (good.length ? `Broke ${harmed}/${good.length} passing drafts. ` : "") +
      `Preservation checks failed on ${failures}/${pairs.length}.`,
  ];
  if (arm === "assisted") {
    const skipped = pairs.filter((p) => !p.assisted.advice).length;
    const incomplete = pairs.filter((p) => p.assisted.advice?.unfinished.length).length;
    lines.push(`  ${skipped} without review, ${incomplete} with unfinished reviews.`);
  }
  return lines;
}

// Under equal odds, sum the smaller binomial tail over discordant pairs and double it.
function signTest(wins: number, losses: number) {
  const n = wins + losses;
  if (!n) return "No discordant pairs.";
  let mass = 2 ** -n;
  let tail = mass;
  for (let i = 1; i <= Math.min(wins, losses); i++) {
    mass *= (n - i + 1) / i;
    tail += mass;
  }
  return `Two-sided sign test p=${Math.min(1, 2 * tail).toPrecision(3)} assuming independent incidents.`;
}

function comparison(pairs: Pair[], prior?: Map<string, Pair>) {
  const label = prior ? "baseline" : diagnosticLabels.alone.toLowerCase();
  const differences = pairs.map(({ name, repo, assisted, alone }) => {
    const other = prior ? prior.get(name)!.assisted : alone;
    return {
      repo,
      delta: Number(assisted.passed) - Number(other.passed),
      reviewed: assisted.advice?.unfinished.length === 0 && (!prior || other.advice?.unfinished.length === 0),
      neither: !assisted.advice && !other.advice,
    };
  });
  const count = (rows: typeof differences) => tally(rows.map((r) => r.delta));
  function summary(scope: string, rows: typeof differences) {
    const { wins, losses, text } = count(rows);
    return `${scope}  ${text}. ${signTest(wins, losses)}`;
  }
  const reviewed = differences.filter((r) => r.reviewed);
  const neither = differences.filter((r) => r.neither);
  const groups = Object.groupBy(differences, (r) => r.repo);
  return [
    summary(`${diagnosticLabels.assisted} vs ${label} (all)`, differences),
    ...Object.keys(groups)
      .sort()
      .map((repo) => `  ${repo}  ${count(groups[repo]!).text}`),
    summary(prior ? "  Both reviews completed" : "  Review completed", reviewed),
    `  Neither author saw a review  ${count(neither).text}`,
  ];
}

export function report(pairs: Pair[], baseline?: Pair[]) {
  if (!pairs.length) throw new Error("No incident pairs to report.");
  if (new Set(pairs.map((p) => p.name)).size !== pairs.length) throw new Error("Duplicate incident name.");
  if (pairs.some((p) => !!p.partial !== !!pairs[0]!.partial))
    throw new Error("Report supplied patches separately from ordinary drafts.");
  const unfinished = pairs.filter((p) => p.draft.stop !== "finished").length;
  const lines = [
    pairs[0]!.partial
      ? "Supplied partial repairs. Times and costs cover the continuation."
      : `Unfinished drafts ${unfinished}/${pairs.length}. Times and costs include the draft.`,
    ...results(diagnosticLabels.alone, pairs, "alone"),
    ...results(diagnosticLabels.assisted, pairs, "assisted"),
    ...comparison(pairs),
  ];
  if (baseline) {
    const prior = new Map(baseline.map((p) => [p.name, p]));
    if (baseline.length !== pairs.length || prior.size !== pairs.length)
      throw new Error("Use a baseline with the same incidents, each listed once.");
    for (const p of pairs) {
      const old = prior.get(p.name);
      if (
        !old ||
        !p.inputs ||
        old.inputs !== p.inputs ||
        !isDeepStrictEqual(p.draft, old.draft) ||
        !isDeepStrictEqual(p.alone, old.alone)
      )
        throw new Error(`Different inputs, draft or rules-only result for ${p.name} in the baseline.`);
    }
    lines.push(...results("Baseline", baseline, "assisted"), ...comparison(pairs, prior));
  }
  return lines.join("\n");
}
