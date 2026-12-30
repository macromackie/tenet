import type { Files } from "./cases.ts";
import type { Arm } from "./sessions.ts";
import type { Receipt } from "./turn.ts";
import { correct } from "./workflows/run.ts";

type Checks = { checks: { correct: boolean } } | Parameters<typeof correct>[0];
type Review = { correct: boolean; unfinished: string[]; status?: number; feedback?: string; changes?: Files };
type Attempt = Checks & {
  passed: boolean;
  seconds: number;
  reviews: Review[];
  steps?: (Receipt & { seconds: number })[];
  openingWaitSeconds?: number | undefined;
};
type Trial = Record<Arm, { first: Attempt }> & {
  name?: string;
  clean?: boolean;
  draft?: { checks: { correct: boolean }; changes: Files } | undefined;
};

export function passesChecks(stage: Checks) {
  return "checks" in stage ? stage.checks.correct : correct(stage);
}

export function verifiedOnly(pairs: Record<Arm, { passed: boolean }>[]) {
  const wins = pairs.filter((r) => r.tenet.passed && !r.alone.passed).length;
  const losses = pairs.filter((r) => r.alone.passed && !r.tenet.passed).length;
  const both = pairs.filter((r) => r.alone.passed && r.tenet.passed).length;
  return `Verified only with Tenet ${wins}, only unaided ${losses}, both ${both}, neither ${pairs.length - wins - losses - both}.`;
}

// A first review can follow several edits. Only a shared, nonempty draft tells us how both started.
function workingDraft({ draft, clean }: Trial) {
  if (!draft) return clean;
  if (Object.keys(draft.changes).length) return draft.checks.correct;
}

function finding(review: Review) {
  return review.status === 1 && !review.unfinished.length && !!review.feedback?.trim();
}

// A verdict is available after the turn that recorded its wait, or before turn one.
export function reviewTimeline({
  steps = [],
  openingWaitSeconds,
  reviews,
}: Pick<Attempt, "steps" | "openingWaitSeconds" | "reviews">) {
  const runs = [];
  let elapsed = openingWaitSeconds ?? 0;
  let firstProbeSeconds: number | undefined;
  if (openingWaitSeconds !== undefined) runs.push({ wait: openingWaitSeconds, elapsed, end: 0 });
  for (const [index, step] of steps.entries()) {
    elapsed += step.seconds;
    // The probe and any comparison with the original finish before the wait for review.
    if (step.probe) firstProbeSeconds ??= elapsed;
    const wait = step.reviewWaitSeconds;
    if (wait === undefined) continue;
    elapsed += wait;
    runs.push({ wait, elapsed, end: index + 1 });
  }
  // A missing measurement makes later pairings ambiguous.
  if (runs.length !== reviews.length) return { elapsed };
  return { elapsed, runs, firstProbeSeconds };
}

function firstEdit(attempt: Attempt) {
  const { steps, reviews } = attempt;
  if (!steps?.length || steps.some((s) => !s.applied)) return;
  const first = steps.findIndex((s) => s.applied.length);
  if (first < 0) return "untouched";
  const { runs } = reviewTimeline(attempt);
  if (!runs) return;
  const prior = reviews.filter((_, i) => runs[i]!.end <= first);
  if (!prior.length) return "before";
  return prior.some(finding) ? "finding" : "other";
}

function names(rows: { name: string | undefined }[]) {
  const list = rows.flatMap((r) => r.name ?? []);
  return list.length ? ` (${list.join(", ")})` : "";
}

function unverified(rows: { tenet: Attempt }[]) {
  const lost = rows.filter((p) => !p.tenet.passed);
  if (!lost.length) return "";
  const broke = lost.filter((p) => !passesChecks(p.tenet)).length;
  return ` With Tenet, ${broke} ended with failing code and ${lost.length - broke} passed checks without finishing.`;
}

export function outcomeReport(rows: Trial[]) {
  const pairs = rows.map((row) => ({
    name: row.name,
    alone: row.alone.first,
    tenet: row.tenet.first,
    working: workingDraft(row),
  }));
  const lines = [verifiedOnly(pairs)];
  const both = pairs.filter((p) => p.alone.passed && p.tenet.passed);
  if (both.length) {
    const faster = both.filter((p) => p.tenet.seconds < 0.95 * p.alone.seconds).length;
    const slower = both.filter((p) => p.tenet.seconds > 1.05 * p.alone.seconds).length;
    lines.push(
      `  Among shared successes, Tenet was over 5% faster on ${faster}, within 5% on ${both.length - faster - slower}, over 5% slower on ${slower}.`,
    );
  }

  const faulty = pairs.filter((p) => p.working === false);
  if (faulty.length) {
    const first = faulty
      .map(({ tenet }) => tenet.reviews[0]?.changes)
      .filter((changes) => changes !== undefined);
    if (first.length) {
      const unchanged = first.filter((changes) => !Object.keys(changes).length);
      lines.push(
        `  Tenet saw the original faulty draft at first review in ${unchanged.length}/${first.length} recorded diffs.`,
      );
    }
    const repairs = faulty.filter((p) => p.tenet.passed);
    const alone = faulty.filter((p) => p.alone.passed).length;
    const saves = repairs.filter((p) => !passesChecks(p.alone));
    const flagged = repairs.filter(({ tenet: { reviews } }) => {
      const first = reviews.findIndex((r) => r.correct);
      return first > 0 && reviews.slice(0, first).some(finding);
    });
    lines.push(
      `  Verified repairs on ${faulty.length} faulty drafts. Tenet ${repairs.length}, unaided ${alone}.`,
    );
    if (repairs.length)
      lines.push(
        `  Unaided code failed checks on ${saves.length} of Tenet’s repairs${names(saves)}.`,
        `  A finding came before the first reviewed patch that passed checks in ${flagged.length}/${repairs.length} verified repairs${names(flagged)}.`,
      );
  }

  const working = pairs.filter((p) => p.working);
  if (working.length) {
    const tracked = working
      .map((p) => ({ ...p, assisted: firstEdit(p.tenet), unaided: firstEdit(p.alone) }))
      .filter((p) => p.assisted && p.unaided);
    if (tracked.length) {
      const alone = tracked.filter((p) => p.unaided === "untouched");
      const tenet = tracked.filter((p) => p.assisted === "untouched");
      const keptAlone = alone.filter((p) => p.alone.passed).length;
      const keptTenet = tenet.filter((p) => p.tenet.passed).length;
      const before = tracked.filter((p) => p.assisted === "before").length;
      const flagged = tracked.filter((p) => p.assisted === "finding").length;
      const edited = tracked.length - tenet.length;
      lines.push(
        `  Tracked edits on ${tracked.length}/${working.length} working drafts. ` +
          `Unaided authors edited ${tracked.length - alone.length} and verified ${keptAlone} untouched. ` +
          `With Tenet they edited ${edited} and verified ${keptTenet} untouched.`,
      );
      if (edited)
        lines.push(
          `  First edits with Tenet. ${before} before review, ${flagged} after a finding, ${edited - before - flagged} after another result.`,
        );
    }
    const lost = working.filter((p) => p.alone.passed && !p.tenet.passed);
    lines.push(
      `  Only the unaided agent finished correctly on ${lost.length}/${working.length} working drafts${names(lost)}.${unverified(lost)}`,
    );
  }

  const interrupted = pairs.filter(({ tenet }) => tenet.reviews.some((r) => r.correct && finding(r)));
  lines.push(
    `  Tenet flagged code that passed checks in ${interrupted.length}/${pairs.length} sessions${names(interrupted)}.${unverified(interrupted)}`,
  );
  return lines;
}
