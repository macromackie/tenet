// Separate variation on a frozen draft from what an author sees on one branch.
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { freeze, type Snapshot } from "@tenet/cli/git";
import { tenetFolder } from "@tenet/cli/memory";
import { MODELS } from "@tenet/cli/reviewer";
import { tracesFolder } from "@tenet/cli/trace";
import {
  applyChanges,
  applyVariant,
  type Case,
  names,
  prepare,
  read,
  trials,
  unrelatedEdit,
} from "./cases.ts";
import { capture, compare, type Expected, grade, matches } from "./grade.ts";
import { inParallel, repeatCount } from "./parallel.ts";
import { checkDraft, watchTrace } from "./review.ts";

async function review(snapshot: Snapshot, folder: string) {
  const { report, seconds, unfinished } = await checkDraft(snapshot, folder);
  return {
    seconds,
    cost: report.cost,
    contracts: report.results,
    status: report.status,
    unfinished,
    visible: capture(report, [], seconds).reports.visible,
  };
}

// The partial and full repairs both start from the broken draft.
function restore(snapshot: Snapshot, change: Case["change"]) {
  const original: Case["change"] = {};
  for (const [path, edit] of Object.entries(change)) {
    original[path] = snapshot.read(path) ?? null;
    if (edit && typeof edit === "object" && "move" in edit) original[edit.move] = snapshot.read(edit.move)!;
  }
  applyChanges(snapshot.root, original);
}

function pair(warm: boolean | null, cold: boolean | null) {
  if (warm === null || cold === null) return "incomplete";
  if (warm && cold) return "both";
  if (warm) return "warm only";
  if (cold) return "cold only";
  return "neither";
}

export async function stability(
  name: string,
  known: Case,
  repeat = 5,
  inspect = review,
  judge = compare,
  coldFirst = false,
) {
  if (!known.regression) throw new Error(`Missing regression for ${name}`);
  using fixture = prepare({ name, known, variant: "broken" });
  const { root, expected, also } = fixture;
  const home = tenetFolder(root);
  using draft = freeze(root);
  applyChanges(root, unrelatedEdit);
  using edited = freeze(root);
  const remaining = applyVariant(root, known, known.incomplete!);
  using partly = freeze(root);
  restore(edited, known.incomplete!.change);
  applyChanges(root, known.repair!);
  using repaired = freeze(root);
  const fault = applyVariant(root, known, known.regression);
  using changed = freeze(root);
  if ([draft, edited, partly, repaired].some((s) => s.tree === changed.tree))
    throw new Error(`The regression for ${name} repeats a previous tree.`);

  // The same advice against the same expected fault gets one verdict across the whole run.
  const grades = new Map<string, Awaited<ReturnType<typeof judge>>>();
  const once: typeof judge = async (why, text) => {
    const key = JSON.stringify([why, text]);
    const prior = grades.get(key);
    if (prior) return { ...prior, cost: 0 };
    const result = await judge(why, text);
    if (!result.answer) return { cost: result.cost, error: "Grading incomplete" };
    grades.set(key, result);
    return result;
  };

  const branch = join(home, String(repeat));
  mkdirSync(branch);
  async function sample(snapshot: Snapshot, planted: Expected[], folder = branch) {
    const readTrace = watchTrace(folder);
    const reviewed = await inspect(snapshot, folder);
    const calls: Record<string, number> = {};
    for (const agent of readTrace()?.agents ?? [])
      calls[agent.role] = (calls[agent.role] ?? 0) + agent.calls.length;

    const { visible, status, unfinished, contracts } = reviewed;
    const { outcomes, ...graded } = await grade(
      { reviewer: [], checker: [], coordinator: [], visible },
      planted,
      planted.length ? also : [],
      once,
    );
    const issues = graded.decisions
      .filter((d) => d.index === 0 && d.direct && matches(d))
      .map((d) => visible[d.number]!.issue);
    const reviewIncomplete = status === 2 || unfinished.length > 0;
    const incomplete = reviewIncomplete || graded.errors.length > 0;
    return {
      tree: snapshot.tree,
      expected: planted,
      ...reviewed,
      calls,
      reviewersReused:
        reviewIncomplete || !contracts.length || contracts.some((c) => c.reused === undefined)
          ? null
          : contracts.every((c) => c.reused),
      ...graded,
      outcome: outcomes[0]?.visible,
      issues,
      caught: incomplete || !planted.length ? null : issues.length > 0,
      incomplete,
    };
  }

  // Continue the last run, even if it missed the fault.
  const fresh = [];
  for (let i = 1; i <= repeat; i++) fresh.push(await sample(draft, expected, join(home, String(i))));
  const first = fresh.at(-1)!;
  const unchanged = await sample(draft, expected);
  const unrelated = await sample(edited, expected);
  const partial = await sample(partly, remaining);
  const fixed = await sample(repaired, []);

  // Both regressions start immediately after the fix. Neither gets the other's diagnosis.
  const replay = join(home, "restore");
  cpSync(branch, replay, { recursive: true, filter: (path) => path !== tracesFolder(branch) });
  const restored = await sample(edited, expected, replay);
  const withHistory = () => sample(changed, fault);
  const withoutHistory = () => sample(changed, fault, join(home, "cold"));
  let warm, cold;
  if (coldFirst) {
    cold = await withoutHistory();
    warm = await withHistory();
  } else {
    warm = await withHistory();
    cold = await withoutHistory();
  }

  const sequence = { unchanged, unrelated, partial };
  const beforeFix = [first, ...Object.values(sequence)];
  const steps = [...fresh, ...Object.values(sequence), fixed, restored, warm, cold];
  const tracked = first.caught && beforeFix.every((s) => !s.incomplete);
  const lost = tracked ? Object.entries(sequence).flatMap(([step, s]) => (s.caught ? [] : [step])) : null;
  const retained = tracked ? first.issues.some((id) => beforeFix.every((s) => s.issues.includes(id))) : null;
  const clear = !fixed.incomplete && beforeFix.every((s) => s.caught) ? fixed.status === 0 : null;

  // A number can outlive a valid diagnosis. Keep the visible text for a reader to decide why.
  const staleCandidates = [];
  const prior = new Set<number>();
  for (const [step, current] of Object.entries({ first, ...sequence, fixed, restored, warm })) {
    if (current.incomplete) continue;
    for (const { issue } of current.visible) {
      if (prior.has(issue) && !current.issues.includes(issue)) staleCandidates.push({ step, issue });
    }
    if (beforeFix.includes(current)) {
      for (const issue of current.issues) prior.add(issue);
    }
  }
  return {
    name,
    also,
    models: MODELS,
    fresh,
    ...sequence,
    fixed,
    restored,
    coldFirst,
    warm,
    cold,
    pair: pair(warm.caught, cold.caught),
    caught: fresh.filter((s) => s.caught).length,
    lost,
    retained,
    staleCandidates,
    clear,
    secondsToClear: clear ? [...beforeFix, fixed].reduce((sum, s) => sum + s.seconds, 0) : null,
    unmatched: steps.flatMap((s) => s.unmatched).length,
    incomplete: steps.filter((s) => s.incomplete).length,
    cost: steps.reduce((sum, s) => sum + s.cost + s.gradingCost, 0),
  };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      set: { type: "string", default: "tune" },
      repeat: { type: "string", default: "5" },
      "at-once": { type: "string", default: "6" },
      save: { type: "string" },
    },
  });
  const repeat = repeatCount(values.repeat);
  const available = names("cases").sort();
  const selected = positionals.length ? [...new Set(positionals)] : available;
  const families = selected.flatMap((name) => {
    if (!available.includes(name)) throw new Error(`Unknown case: ${name}`);
    const known = read<Case>("cases", name);
    if (!positionals.length && (!known.incomplete || (values.set !== "all" && known.set !== values.set)))
      return [];
    trials(name, known, true);
    return [{ name, known }];
  });
  if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY to run live evaluations.");
  const results = await inParallel(
    families.map((family, i) => ({ ...family, coldFirst: i % 2 === 1 })),
    ({ name, known, coldFirst }) => stability(name, known, repeat, review, compare, coldFirst),
    values,
  );
  const answer = (value: boolean | null) => (value === null ? "unknown" : value ? "yes" : "no");
  for (const r of results) {
    const lost = r.lost === null ? "unknown" : r.lost.join(", ") || "none";
    const fixed = r.secondsToClear === null ? "" : ` in ${r.secondsToClear.toFixed(1)} s`;
    const diagnosis = (s: typeof r.warm) => (s.incomplete ? "incomplete" : s.outcome);
    console.log(
      `${r.name}: caught ${r.caught}/${repeat} fresh, reused all reviewer answers ${answer(r.unchanged.reviewersReused)}, kept number ${answer(r.retained)}, lost at ${lost}`,
    );
    console.log(
      `  Scripted fix passed ${answer(r.fixed.incomplete ? null : r.fixed.status === 0)}, tracked issue cleared ${answer(r.clear)}${fixed}, ${r.staleCandidates.length} possible stale reports`,
    );
    console.log(
      `  Restored ${diagnosis(r.restored)}, changed with history ${diagnosis(r.warm)}, without history ${diagnosis(r.cold)}, ${r.unmatched} unmatched, ${r.incomplete} incomplete, $${r.cost.toFixed(3)}`,
    );
  }
  const tracked = results.filter((r) => r.clear !== null);
  console.log(
    `${results.length} incidents. ${results.filter((r) => !r.fixed.incomplete && r.fixed.status === 0).length} scripted fixes passed. Of ${tracked.length} tracked fixes, ${tracked.filter((r) => r.clear).length} cleared.`,
  );
  const exact = results.map((r) => r.restored);
  const reused = exact.filter((s) => s.reviewersReused);
  console.log(
    `Exact restorations caught ${exact.filter((s) => s.caught).length}/${exact.length}, ${exact.filter((s) => s.incomplete).length} incomplete.`,
  );
  console.log(
    `${reused.length} restorations reused all reviewer answers. Of these, ${reused.filter((s) => s.calls.check).length} called a checker.`,
  );
  console.log(
    "Changed regression by incident: " +
      (["both", "warm only", "cold only", "neither", "incomplete"] as const)
        .map((key) => `${key} ${results.filter((r) => r.pair === key).length}`)
        .join(", "),
  );
  if (results.some((r) => r.incomplete)) process.exitCode = 2;
}
