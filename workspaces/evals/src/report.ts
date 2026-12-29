import type { Pair } from "./workflows/run.ts";

type Arm = Pair["alone"];
const both = (a: Arm) => a.first.passed && a.next.passed;

function describe(a: Arm) {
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

export type ReviewedSession = {
  openingWaitSeconds?: number | undefined;
  passed: boolean;
  reviews: { seconds: number; clear: boolean; correct: boolean }[];
  steps?: { seconds: number; reviewWaitSeconds?: number }[];
  clearedRepair: boolean | null;
};

// Turns include the author's checks. Only the wait beyond those checks adds time.
export function turnTimes({ steps = [], reviews, passed, openingWaitSeconds }: ReviewedSession) {
  const first = reviews.findIndex((r) => r.clear && r.correct);
  const measured = [];
  let elapsed = openingWaitSeconds ?? 0;
  if (openingWaitSeconds !== undefined) measured.push({ wait: openingWaitSeconds, elapsed });
  for (const step of steps) {
    elapsed += step.seconds;
    const wait = step.reviewWaitSeconds;
    if (wait === undefined) continue;
    elapsed += wait;
    measured.push({ wait, elapsed });
  }
  // A missing measurement makes the position of the remaining waits ambiguous.
  const runs = measured.length === reviews.length && Number.isFinite(elapsed) ? measured : [];
  const until = runs[first]?.elapsed;
  const after = passed && until !== undefined ? elapsed - until : undefined;
  return { runs, until, after, cleared: first >= 0, passed };
}

export function convergence(stages: ReviewedSession[], faulty: ReviewedSession[]) {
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
  const repairs = faulty.filter((s) => s.clearedRepair !== null);
  const cleared = repairs.filter((s) => s.clearedRepair).length;
  if (repairs.length) lines.push(`  ${cleared}/${repairs.length} first working repairs cleared immediately.`);
  if (faulty.length > repairs.length)
    lines.push(`  Faulty drafts with no working repair reviewed: ${faulty.length - repairs.length}.`);

  const times = stages.map(turnTimes);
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
    const until = correct.flatMap((t) => t.until ?? []);
    lines.push(
      `  A working change cleared in ${correct.length}/${stages.length} sessions. Of those, ${lost} ended without a verified submission.`,
      `  Turn time through the first correct pass, ${until.length}/${correct.length} timed. ${timing(until)}.`,
    );
    if (counts.length) {
      const after = correct.flatMap((t) => t.after ?? []);
      lines.push(
        `  Later turn time for verified submissions, ${after.length}/${counts.length} timed. ${timing(after)}.`,
      );
    }
  }
  return lines;
}

type Stage = { cost: number; seconds: number };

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
  for (const { project, name, alone, assisted } of pairs)
    console.log(`${project}/${name}: alone ${describe(alone)}, assisted ${describe(assisted)}`);

  const matched = pairs.filter((p) => p.alone.first.passed && p.assisted.first.passed);
  for (const arm of ["alone", "assisted"] as const) {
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
      `${arm}: ${list.filter((a) => a.first.passed).length}/${list.length} first, ${wins}/${list.length} both. ${edited} clean drafts edited, ${lost} with regressions.`,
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
    `Both tasks only with Tenet: ${helped}. Only without: ${hurt}. Tied: ${pairs.length - helped - hurt}.`,
  );
}
