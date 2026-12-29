import { authorReport } from "./author-report.ts";
import { arms, sessionStages, type Arm, type Outcome } from "./sessions.ts";
import { type Receipt, sessionBudget } from "./turn.ts";
import { correct, type Pair } from "./workflows/run.ts";

export const diagnosticLabels = { alone: "Rules only", assisted: "Tenet" };

type Workflow = Pair["alone"];
const both = (a: Workflow) => a.first.passed && a.next.passed;

function describe(a: Workflow) {
  const status = [a.first, a.next].map((s) => (s.passed ? "pass" : s.stop === "time" ? "timeout" : "fail"));
  const paths = Object.keys(a.next.changes);
  return `${status.join("/")} in ${(a.first.seconds + a.next.seconds).toFixed(1)}s (next edited ${paths.join(", ") || "nothing"})`;
}

export function median(values: number[]) {
  return middle(values.toSorted((a, b) => a - b));
}

function middle(sorted: number[]) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const rank = (count: number, fraction: number) => Math.ceil(count * fraction) - 1;

export function timing(seconds: number[]) {
  if (!seconds.length) return "No timing data";
  const sorted = seconds.toSorted((a, b) => a - b);
  const p90 = sorted[rank(sorted.length, 0.9)]!;
  return `Median ${middle(sorted).toFixed(1)}s, p90 ${p90.toFixed(1)}s`;
}

type ReviewedSession = {
  openingWaitSeconds?: number | undefined;
  passed: boolean;
  reviews: { seconds: number; clear: boolean; correct: boolean; falseGreen: boolean; unfinished: string[] }[];
  steps?: (Receipt & { seconds: number })[];
  clearedRepair: boolean | null;
};

// Turns include the author's checks. Only the wait beyond those checks adds time.
function turnTimes({ steps = [], reviews, passed, openingWaitSeconds }: ReviewedSession) {
  const first = reviews.findIndex((r) => r.clear && r.correct);
  const measured = [];
  let elapsed = openingWaitSeconds ?? 0;
  if (openingWaitSeconds !== undefined) measured.push({ wait: openingWaitSeconds, elapsed, end: 0 });
  for (const [index, step] of steps.entries()) {
    elapsed += step.seconds;
    const wait = step.reviewWaitSeconds;
    if (wait === undefined) continue;
    elapsed += wait;
    measured.push({ wait, elapsed, end: index + 1 });
  }
  // A missing measurement makes the position of the remaining waits ambiguous.
  const runs = measured.length === reviews.length && Number.isFinite(elapsed) ? measured : [];
  const result = { runs, cleared: first >= 0, passed };
  const pass = runs[first];
  if (!pass || steps.some((s) => !s.applied)) return result;
  const later = steps.slice(pass.end);
  // A planned test runs alongside review. Its result and the verdict reach the author together.
  const check = steps[pass.end - 1];
  const work = {
    seconds: elapsed - pass.elapsed,
    submitted: passed && later.length === 1,
    edited: later.some((s) => s.applied.length),
    failed: check?.probe?.ok === false,
    original: check?.original?.ok === false,
  };
  return { ...result, until: pass.elapsed, work };
}

function convergence(stages: ReviewedSession[]) {
  const counts = stages
    .filter((s) => s.passed)
    .map((s) => s.reviews.length)
    .sort((a, b) => a - b);
  // Failed sessions still count toward the number of completions needed.
  const calls = (fraction: number) => counts[rank(stages.length, fraction)] ?? "unreached";
  const by = [1, 2, 3].map((n) => counts.filter((c) => c <= n).length);
  const skipped = stages.filter((s) => !s.reviews.length).length;
  const tail = stages.filter((s) => s.reviews.length > 3).length;
  const lines = [
    `  Verified by run 1/2/3: ${by.join("/")} of ${stages.length}. ${skipped} without review, ${tail} reached run 4.`,
    `  Runs to verified submission: median ${calls(0.5)}, p90 ${calls(0.9)}.`,
  ];
  const repairs = stages.filter((s) => s.clearedRepair !== null);
  const cleared = repairs.filter((s) => s.clearedRepair).length;
  if (repairs.length) lines.push(`  ${cleared}/${repairs.length} first working repairs cleared immediately.`);
  const reviews = stages.flatMap((s) => s.reviews);
  const later = stages.reduce((sum, s) => {
    const working = s.reviews.findIndex((r) => r.correct);
    return working === -1 ? sum : sum + s.reviews.length - working - 1;
  }, 0);
  const { falsePasses, incomplete } = countProblems(reviews);
  lines.push(
    `  Reviews ${reviews.length}. False passes ${falsePasses}, incomplete reviews ${incomplete}, reviews after the first working change ${later}.`,
  );

  const times = stages.map(turnTimes);
  const waits = times.flatMap(({ runs }) =>
    runs.length ? runs.reduce((sum, run) => sum + run.wait, 0) : [],
  );
  lines.push(`  Total wait for review, ${waits.length}/${stages.length} measured. ${timing(waits)}.`);
  for (const index of [0, 1]) {
    const durations = stages.flatMap((s) => s.reviews[index]?.seconds ?? []);
    const waits = times.flatMap((t) => t.runs[index]?.wait ?? []);
    if (!durations.length) break;
    lines.push(
      `  Run ${index + 1} duration. ${timing(durations)}. Author wait, ${waits.length}/${durations.length} measured. ${timing(waits)}.`,
    );
  }
  const correct = times.filter((t) => t.cleared);
  if (correct.length) {
    const lost = correct.filter((t) => !t.passed).length;
    const timed = correct.filter((t) => "work" in t);
    const until = timed.map((t) => t.until);
    lines.push(
      `  A working change cleared in ${correct.length}/${stages.length} sessions. Of those, ${lost} ended without a verified submission.`,
      `  Turn time through the first correct pass, ${until.length}/${correct.length} timed. ${timing(until)}.`,
    );
    if (counts.length) {
      const after = timed.filter((t) => t.passed).map((t) => t.work.seconds);
      lines.push(
        `  Later turn time for verified submissions, ${after.length}/${counts.length} timed. ${timing(after)}.`,
      );
    }
    const work = timed.map((t) => t.work);
    if (work.length) {
      const failed = work.filter((w) => w.failed);
      const seconds = (rows: typeof work) => rows.reduce((sum, w) => sum + w.seconds, 0).toFixed(1);
      lines.push(
        `  After ${work.length} measured passes, ${work.filter((w) => w.submitted).length} submitted next turn, ${work.filter((w) => w.edited).length} edited again.`,
      );
      if (failed.length)
        lines.push(
          `  ${failed.length} failed a probe (${failed.filter((w) => w.original).length} also failed on the original). Those sessions took ${seconds(failed)}s of ${seconds(work)}s after the pass.`,
        );
    }
  }
  return lines;
}

type Stage = { cost: number; seconds: number };

type Submission = ReviewedSession &
  Stage & { chargedSeconds: number; submittedSeconds?: number | undefined; stop: string } & (
    { checks: { correct: boolean } } | Parameters<typeof correct>[0]
  );
type FollowUp = Outcome<Submission>["next"][number];
export type BundleTrial = { trial: number; name?: string } & Record<Arm, Outcome<Submission>>;

function firstPair(row: BundleTrial) {
  return { alone: row.alone.first, tenet: row.tenet.first };
}

export function pairedTime(label: string, rows: BundleTrial[]) {
  return compareTime(label, rows.map(firstPair));
}

function compareTime(label: string, pairs: Record<Arm, { passed: boolean; seconds: number }>[]) {
  const paired = pairs.filter((r) => r.alone.passed && r.tenet.passed);
  if (!paired.length) return `${label}. No jointly verified submissions.`;
  const deltas = paired.map((r) => r.tenet.seconds - r.alone.seconds);
  const slower = deltas.filter((d) => d > 0).length;
  const change = median(paired.map((r) => 100 * (r.tenet.seconds / r.alone.seconds - 1)));
  const relative =
    change === 0 ? "unchanged" : `${Math.abs(change).toFixed(1)}% ${change < 0 ? "shorter" : "longer"}`;
  return `${label}. Tenet slower on ${slower}/${paired.length}. ${timing(deltas)} (Tenet minus unaided). Median relative time ${relative}.`;
}

function verifiedOnly(pairs: Record<Arm, { passed: boolean }>[]) {
  const wins = pairs.filter((r) => r.tenet.passed && !r.alone.passed).length;
  const losses = pairs.filter((r) => r.alone.passed && !r.tenet.passed).length;
  return `Verified only with Tenet ${wins}, only unaided ${losses}.`;
}

function throughRepair({ first, repair }: Outcome<Submission>) {
  const passed = first.passed || repair?.passed === true;
  return {
    passed,
    seconds: passed ? first.seconds + (repair?.seconds ?? 0) : 2 * sessionBudget.seconds,
    cost: first.cost + (repair?.cost ?? 0),
    repair,
  };
}

function countProblems(reviews: ReviewedSession["reviews"]) {
  const falsePasses = reviews.filter((r) => r.falseGreen).length;
  const incomplete = reviews.filter((r) => r.unfinished.length).length;
  return { falsePasses, incomplete };
}

function reviewProblems(stages: Submission[]) {
  const { falsePasses, incomplete } = countProblems(stages.flatMap((s) => s.reviews));
  if (!falsePasses && !incomplete) return "";
  return ` False passes ${falsePasses}, incomplete reviews ${incomplete}.`;
}

function repairReport(rows: BundleTrial[]) {
  // Old runs and workflows never offered a correction. A null repair means no attempt was due.
  if (rows.every((r) => r.alone.repair === undefined && r.tenet.repair === undefined)) return [];
  if (rows.every((r) => r.alone.first.passed && r.tenet.first.passed)) return ["No corrections needed."];
  const pairs = rows.map((r) => ({ alone: throughRepair(r.alone), tenet: throughRepair(r.tenet) }));
  const lines = [
    "Including one correction for an incorrect submission. Unverified work costs both time windows.",
  ];
  for (const arm of arms) {
    const label = arm === "alone" ? "Unaided" : "Tenet";
    const outcomes = pairs.map((p) => p[arm]);
    const attempts = outcomes.flatMap((s) => s.repair ?? []);
    const failed = outcomes.filter((s) => !s.passed).length;
    const cost = outcomes.reduce((sum, s) => sum + s.cost, 0);
    const recovered = attempts.filter((s) => s.passed).length;
    const times = outcomes.map((s) => s.seconds);
    lines.push(
      `${label} verified ${outcomes.length - failed}/${outcomes.length} after corrections. ` +
        `${recovered} recovered, ${failed} still unverified. ${timing(times)}. $${cost.toFixed(3)} including corrections.${reviewProblems(attempts)}`,
    );
  }
  lines.push(verifiedOnly(pairs), compareTime("Through repair", pairs));
  return lines;
}

// Each follow-up starts from the first submission. Count its time per pair and its cost once.
function throughFollowUp(first: Submission, { alreadySolved, result }: FollowUp) {
  const added = alreadySolved ? 0 : (result?.chargedSeconds ?? sessionBudget.seconds);
  const passed = first.passed && (alreadySolved || result?.passed === true);
  return { passed, seconds: first.chargedSeconds + added, alreadySolved, result };
}

function pairSummary(label: string, pairs: ReturnType<typeof throughFollowUp>[], cost: number) {
  const times = pairs.map((p) => p.seconds);
  const completed = pairs.filter((p) => p.passed).length;
  const already = pairs.filter((p) => p.alreadySolved).length;
  const attempts = pairs.flatMap((p) => p.result ?? []);
  const total = attempts.reduce((sum, result) => sum + result.cost, cost);
  return `${label} completed ${completed}/${times.length} pairs. ${timing(times)}. ${already} already solved. $${total.toFixed(3)} for first requests and follow-ups.${reviewProblems(attempts)}`;
}

export function bundleReport<T extends BundleTrial>(trials: T[], details?: (rows: T[]) => string[]) {
  const reports = [];
  for (const [trial, rows] of Map.groupBy(trials, (r) => r.trial)) {
    const lines = [`Trial ${trial}. Failed submissions count at the deadline.`, ...trialSummary(rows)];
    if (details) lines.push(...details(rows));
    reports.push(lines.join("\n"));
  }
  return reports.join("\n\n");
}

function trialSummary(rows: BundleTrial[]) {
  const lines = [];
  const pairs = rows.flatMap(({ alone, tenet }) =>
    alone.next.map((next, i) => ({
      alone: throughFollowUp(alone.first, next),
      tenet: throughFollowUp(tenet.first, tenet.next[i]!),
    })),
  );
  const followUps: string[] = [];
  for (const arm of arms) {
    const label = arm === "alone" ? "Unaided" : "Tenet";
    const starts = rows.map((r) => r[arm].first);
    const passed = starts.filter((s) => s.passed).length;
    const working = starts.filter((s) => ("checks" in s ? s.checks.correct : correct(s))).length;
    const timeouts = starts.filter((s) => s.stop === "time").length;
    const escalations = starts.filter((s) => s.stop === "owner").length;
    const cost = starts.reduce((sum, s) => sum + s.cost, 0);
    const times = starts.map((s) => s.chargedSeconds);
    lines.push(
      `${label} verified ${passed}/${rows.length}. ${timing(times)}. $${cost.toFixed(3)} spent. ${working - passed} passed checks without finishing. ${timeouts} timed out, ${escalations} escalated.`,
    );
    const submitted = starts.flatMap((s) => (s.passed ? (s.submittedSeconds ?? []) : []));
    if (submitted.length) {
      lines.push(
        `  Before grading, timed ${submitted.length} of ${passed} verified submissions. ${timing(submitted)}.`,
      );
    }
    const stages = rows.flatMap((r) => sessionStages(r[arm]).map((stage) => ({ ...stage, name: r.name })));
    const author = authorReport(stages);
    if (author.length) {
      const total = stages.reduce((sum, s) => sum + s.cost, 0);
      lines.push(`  All stages including corrections and follow-ups cost $${total.toFixed(3)}.`, ...author);
    }
    if (pairs.length) {
      const outcomes = pairs.map((p) => p[arm]);
      followUps.push(pairSummary(label, outcomes, cost));
    }
  }
  const firsts = rows.map(firstPair);
  lines.push(verifiedOnly(firsts), compareTime("Both verified", firsts));
  lines.push(...convergence(rows.map((r) => r.tenet.first)), ...repairReport(rows), ...followUps);
  if (pairs.length) lines.push(compareTime("Through follow-up", pairs));
  return lines;
}

// All attempts contribute spend, including those that ran out of time or failed a check.
export function totals(attempts: { first: Stage; next: Stage; passed: boolean }[], unit: string) {
  const times = attempts.map(({ first, next }) => first.seconds + next.seconds);
  const cost = attempts.reduce((sum, { first, next }) => sum + first.cost + next.cost, 0);
  const passed = attempts.filter((a) => a.passed).length;
  const spending =
    `$${cost.toFixed(3)} total` + (passed ? `, $${(cost / passed).toFixed(3)} per ${unit}.` : ".");
  return { times, passed, spending };
}

export function summarizeWorkflows(pairs: Pair[]) {
  console.log("Single-review diagnostic. Both authors received the contracts.");
  for (const { project, name, alone, assisted } of pairs)
    console.log(
      `${project}/${name}: ${diagnosticLabels.alone} ${describe(alone)}, ${diagnosticLabels.assisted} ${describe(assisted)}`,
    );

  const matched = pairs.filter((p) => p.alone.first.passed && p.assisted.first.passed);
  for (const arm of ["alone", "assisted"] as const) {
    const label = diagnosticLabels[arm];
    const list = pairs.map((p) => p[arm]);
    const {
      times,
      passed: wins,
      spending,
    } = totals(
      list.map((a) => ({ first: a.first, next: a.next, passed: both(a) })),
      "completed workflow",
    );
    const edited = pairs.filter((p) => p.clean && Object.keys(p[arm].first.changes).length).length;
    const lost = list.filter((a) => a.first.lost.length || (a.first.passed && a.next.lost.length)).length;
    console.log(
      `${label}: ${list.filter((a) => a.first.passed).length}/${list.length} first, ${wins}/${list.length} both. ${edited} clean drafts edited, ${lost} with regressions.`,
    );
    console.log(
      `  Median ${median(times).toFixed(1)}s, longest ${Math.max(...times).toFixed(1)}s. ${spending}`,
    );
    if (matched.length) {
      const next = matched.map((p) => p[arm].next);
      console.log(
        `  Where both first edits passed: ${next.filter((s) => s.passed).length}/${matched.length} follow-ups passed, median ${median(next.map((s) => s.seconds)).toFixed(1)}s.`,
      );
    }
  }
  const helped = pairs.filter((p) => both(p.assisted) && !both(p.alone)).length;
  const hurt = pairs.filter((p) => both(p.alone) && !both(p.assisted)).length;
  console.log(
    `Both tasks only with review: ${helped}. Only without: ${hurt}. Tied: ${pairs.length - helped - hurt}.`,
  );
}
