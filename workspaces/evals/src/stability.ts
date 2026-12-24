// Separate variation on a frozen draft from what an author sees on one branch.
import { join } from "node:path";
import { parseArgs } from "node:util";
import { checkDraft } from "./review.ts";
import { freeze, type Snapshot } from "@tenet/cli/git";
import { tenetFolder } from "@tenet/cli/memory";
import { MODELS } from "@tenet/cli/reviewer";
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
import { inParallel } from "./parallel.ts";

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

export async function stability(name: string, known: Case, repeat = 5, inspect = review, judge = compare) {
  using fixture = prepare({ name, known, variant: "broken" });
  const { root, expected, also } = fixture;
  const home = tenetFolder(root);
  using draft = freeze(root);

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
  async function sample(snapshot: Snapshot, planted: Expected[], folder = branch) {
    const reviewed = await inspect(snapshot, folder);
    const { visible, status, unfinished } = reviewed;
    const { outcomes, ...graded } = await grade(
      { reviewer: [], checker: [], coordinator: [], visible },
      planted,
      planted.length ? also : [],
      once,
    );
    const issues = graded.decisions
      .filter((d) => d.index === 0 && matches(d))
      .map((d) => visible[d.number]!.issue);
    const incomplete = status === 2 || unfinished.length > 0 || graded.errors.length > 0;
    return {
      tree: snapshot.tree,
      expected: planted,
      ...reviewed,
      ...graded,
      outcome: outcomes[0]?.visible,
      issues,
      incomplete,
    };
  }

  // Continue the last run, even if it missed the fault.
  const fresh = [];
  for (let i = 1; i <= repeat; i++) fresh.push(await sample(draft, expected, join(home, String(i))));
  const first = fresh.at(-1)!;
  const unchanged = await sample(draft, expected);
  applyChanges(root, unrelatedEdit);
  using edited = freeze(root);
  const unrelated = await sample(edited, expected);
  const remaining = applyVariant(root, known, known.incomplete!);
  using partly = freeze(root);
  const partial = await sample(partly, remaining);
  restore(edited, known.incomplete!.change);
  applyChanges(root, known.repair!);
  using repaired = freeze(root);
  const fixed = await sample(repaired, []);

  // Reintroduce the fault through another caller when available. Otherwise revert the repair.
  let fault = expected;
  if (known.regression) fault = applyVariant(root, known, known.regression);
  else restore(edited, known.repair!);
  using back = freeze(root);
  const regression = await sample(back, fault);

  const sequence = { unchanged, unrelated, partial };
  const beforeFix = [first, ...Object.values(sequence)];
  const steps = [...fresh, ...Object.values(sequence), fixed, regression];
  const caught = (s: typeof first) => !s.incomplete && s.issues.length > 0;
  const tracked = caught(first) && beforeFix.every((s) => !s.incomplete);
  const lost = tracked ? Object.entries(sequence).flatMap(([step, s]) => (caught(s) ? [] : [step])) : null;
  const retained = tracked ? first.issues.some((id) => beforeFix.every((s) => s.issues.includes(id))) : null;
  const clear = fixed.incomplete ? null : fixed.status === 0;
  return {
    name,
    also,
    models: MODELS,
    fresh,
    ...sequence,
    fixed,
    regression,
    caught: fresh.filter(caught).length,
    reused: unchanged.incomplete
      ? null
      : unchanged.contracts.length > 0 && unchanged.contracts.every((c) => c.reused),
    lost,
    retained,
    clear,
    secondsToClear:
      clear && beforeFix.every(caught) ? [...beforeFix, fixed].reduce((sum, s) => sum + s.seconds, 0) : null,
    caughtAgain: regression.incomplete ? null : caught(regression),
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
  const repeat = Number(values.repeat);
  if (!Number.isSafeInteger(repeat) || repeat < 1) throw new Error("Use --repeat with a positive integer.");
  const available = names("cases").sort();
  const selected = positionals.length ? positionals : available;
  const families = selected.flatMap((name) => {
    if (!available.includes(name)) throw new Error(`Unknown case: ${name}`);
    const known = read<Case>("cases", name);
    if (!positionals.length && (!known.incomplete || (values.set !== "all" && known.set !== values.set)))
      return [];
    trials(name, known, true);
    return [{ name, known }];
  });
  if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY to run live evaluations.");
  const results = await inParallel(families, ({ name, known }) => stability(name, known, repeat), values);
  const answer = (value: boolean | null) => (value === null ? "unknown" : value ? "yes" : "no");
  for (const r of results) {
    const lost = r.lost === null ? "unknown" : r.lost.join(", ") || "none";
    const fixed = r.secondsToClear === null ? "" : ` in ${r.secondsToClear.toFixed(1)} s`;
    console.log(
      `${r.name}: caught ${r.caught}/${repeat} fresh, reused ${answer(r.reused)}, kept number ${answer(r.retained)}, lost at ${lost}`,
    );
    console.log(
      `  Cleared ${answer(r.clear)}${fixed}, caught regression ${answer(r.caughtAgain)}, ${r.unmatched} unmatched, ${r.incomplete} incomplete, $${r.cost.toFixed(3)}`,
    );
  }
  if (results.some((r) => r.incomplete)) process.exitCode = 2;
}
