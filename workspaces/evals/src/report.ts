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

export const rank = (count: number, fraction: number) => Math.ceil(count * fraction) - 1;

export function timing(seconds: number[]) {
  const sorted = seconds.toSorted((a, b) => a - b);
  const p90 = sorted[rank(sorted.length, 0.9)]!;
  return `Median ${middle(sorted).toFixed(1)}s, p90 ${p90.toFixed(1)}s`;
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
