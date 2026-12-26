import { isDeepStrictEqual } from "node:util";
import { timing, totals } from "../report.ts";
import { type Arm, arms } from "../sessions.ts";
import type { Pair } from "./experiment.ts";

function tally(deltas: number[]) {
  const wins = deltas.filter((d) => d > 0).length;
  const losses = deltas.filter((d) => d < 0).length;
  return { wins, losses, text: `wins ${wins}, losses ${losses}, ties ${deltas.length - wins - losses}` };
}

type Submission = Pick<Pair["draft"], "checks" | "passed"> & { chargedSeconds: number; reviews: unknown[] };
type Trial = Record<Arm, { first: Submission }> & {
  trial: number;
  frozen: boolean;
  draft: Pick<Pair["draft"], "changes" | "checks" | "seconds">;
};

export function sessionReport(trials: Trial[]) {
  const rows = trials.filter((r) => r.trial === 1);
  const drafts = rows.filter((r) => Object.keys(r.draft.changes).length);
  const working = drafts.filter((r) => r.draft.checks.correct);
  const faulty = drafts.filter((r) => !r.draft.checks.correct);
  const lines = [
    `First trials only. ${rows.length} tasks, ${working.length} working drafts, ${faulty.length} faulty, ${rows.length - drafts.length} empty.`,
    "Final checks include unfinished work. Empty drafts count toward time and submissions only.",
  ];
  for (const arm of arms) {
    const times = rows.map((r) => r[arm].first.chargedSeconds + (r.frozen ? 0 : r.draft.seconds));
    const passed = rows.filter((r) => r[arm].first.passed).length;
    const fixed = faulty.filter((r) => r[arm].first.checks.correct).length;
    const broke = working.filter((r) => !r[arm].first.checks.correct).length;
    lines.push(
      `${arm} verified ${passed}/${rows.length}. ${timing(times)}. Repairs ${fixed}, regressions ${broke}.`,
    );
  }

  for (const other of ["alone", "baseline"] as const) {
    function score(group: Trial[], passed: (s: Submission) => boolean) {
      return tally(group.map((r) => Number(passed(r.candidate.first)) - Number(passed(r[other].first))));
    }
    const label = other === "alone" ? "unaided" : "baseline";
    const byThree = score(rows, (s) => s.passed && s.reviews.length <= 3);
    const final = score(rows, (s) => s.passed);
    const cutoff = other === "alone" ? "at full budget" : "by run three";
    lines.push(`Candidate by run three vs ${label} ${cutoff} — ${byThree.text}. Final — ${final.text}.`);
    if (faulty.length) {
      const { wins, losses } = score(faulty, (s) => s.checks.correct);
      lines.push(`  Drafts fixed by just one author — candidate ${wins}, ${label} ${losses}.`);
    }
    const deltas = working
      .filter((r) => r.candidate.first.passed && r[other].first.passed)
      .map((r) => r.candidate.first.chargedSeconds - r[other].first.chargedSeconds);
    if (deltas.length) {
      const slower = deltas.filter((d) => d > 0).length;
      lines.push(
        `  Working drafts both verified. Candidate slower on ${slower}/${deltas.length}. ${timing(deltas)} (candidate minus ${label}).`,
      );
    }
  }
  return lines.join("\n");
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
  const label = prior ? "baseline" : "unaided";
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
    summary(`Tenet vs ${label} (all)`, differences),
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
    ...results("Unaided", pairs, "alone"),
    ...results("Tenet", pairs, "assisted"),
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
        throw new Error(`Different inputs, draft or unaided result for ${p.name} in the baseline.`);
    }
    lines.push(...results("Baseline", baseline, "assisted"), ...comparison(pairs, prior));
  }
  return lines.join("\n");
}
