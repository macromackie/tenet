// Runs Tenet on changes with known answers. See ../README.md.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { plan } from "@tenet/cli/plan";
import { checkChange } from "@tenet/cli/check";
import { loadContracts } from "@tenet/cli/contracts";
import { freeze } from "@tenet/cli/git";
import { type Finding, Memory, tenetFolder } from "@tenet/cli/memory";
import { judge } from "@tenet/cli/review";
import { type ModelChoice, MODELS, openReviewers } from "@tenet/cli/reviewer";
import { tracesFolder, type Recorded } from "@tenet/cli/trace";
import { type Case, read, names, applyChanges, prepare, trials, type Trial } from "./cases.ts";
import { capture, grade, stages } from "./grade.ts";
import { probes } from "./probes.ts";
import { editor, summarizeRepairs } from "./repair.ts";
import { median, summarizeWorkflows } from "./report.ts";
import { workflows, workflow } from "./workflows/run.ts";
import { plainAgent } from "./plain-agent.ts";

type Reason = { case: string; finding: Finding; reason: string; accept: boolean; because: string };
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    set: { type: "string", default: "tune" },
    plain: { type: "string" },
    reasons: { type: "boolean" },
    families: { type: "boolean" },
    workflows: { type: "boolean" },
    repairs: { type: "boolean" },
    review: { type: "string" },
    check: { type: "string" },
    "at-once": { type: "string", default: "6" },
    save: { type: "string" },
  },
});
const pick = (role: "review" | "check") => {
  const [modelId, thinkingLevel] = (values[role] ?? "").split("@");
  return modelId
    ? { ...MODELS[role], modelId, thinkingLevel: thinkingLevel ?? MODELS[role].thinkingLevel }
    : MODELS[role];
};
const models = {
  ...MODELS,
  review: pick("review"),
  check: pick("check"),
} as ModelChoice;

async function review(
  snapshot: ReturnType<typeof freeze>,
  known?: Case,
  stopAt = performance.now() + 110_000,
) {
  const folder = tenetFolder(snapshot.root);
  const contracts = loadContracts(snapshot);
  const started = performance.now();
  const memory = new Memory(folder, "eval");
  const report = await checkChange(
    { plan: plan(snapshot, contracts, [], models), memory, folder },
    { stopAt },
  );
  const seconds = (performance.now() - started) / 1000;
  const dir = tracesFolder(folder);
  const [file] = existsSync(dir) ? readdirSync(dir) : [];
  const trace = file ? (JSON.parse(readFileSync(join(dir, file), "utf8")) as Recorded) : undefined;
  const result = capture(report, trace?.agents ?? [], seconds);
  const unfinished = report.unfinished.map(({ name: what, why }) => `${what}: ${why}`);
  if (!trace) unfinished.push("Missing review trace");
  if (report.status === 2 && !unfinished.length) unfinished.push("No review verdict");
  let resolution;
  if (!values.families && !values.repairs && known?.repair && report.open.length && !unfinished.length) {
    applyChanges(snapshot.root, known.repair);
    using after = freeze(snapshot.root);
    const verified = await checkChange(
      { plan: plan(after, loadContracts(after), [], models), memory, folder },
      { stopAt: performance.now() + 110_000 },
    );
    resolution = {
      seconds: (performance.now() - started) / 1000,
      clear: verified.status === 0,
      cost: report.cost + verified.cost,
    };
  }
  return { ...result, seconds, cost: report.cost, unfinished, resolution };
}

async function runCase(trial: Trial) {
  using fixture = prepare(trial);
  const { root, expected, also } = fixture;
  using snapshot = freeze(root);
  const { known, variant, name } = trial;
  const result = values.plain
    ? await plainAgent(snapshot, loadContracts(snapshot), values.plain)
    : await review(snapshot, known);
  const grading = await grade(result.reports, expected, also);
  return { name, variant, expected, also, ...result, ...grading };
}

async function runReason(name: string) {
  const known = read<Reason>("reasons", name);
  using fixture = prepare({ name: known.case, known: read<Case>("cases", known.case), variant: "broken" });
  using snapshot = freeze(fixture.root);
  const started = performance.now();
  const contract = loadContracts(snapshot).find(({ id }) => id === known.finding.contract);
  if (!contract) throw new Error(`no contract called ${known.finding.contract}`);
  const folder = tenetFolder(fixture.root);
  const reviewers = await openReviewers(join(folder, "reviewers.sqlite"), snapshot, { models });
  try {
    const finding = { ...known.finding, number: 1, state: "open" as const, confirmed: true, rule: "" };
    const [judged] = await judge([{ finding, reason: known.reason }], contract, {
      snapshot,
      memory: new Memory(folder, "eval"),
      reviewers,
    });
    const cost = await reviewers.cost();
    return { name, known, verdict: judged!.verdict, cost, seconds: (performance.now() - started) / 1000 };
  } finally {
    await reviewers.close();
  }
}

async function inParallel<T, U>(list: T[], work: (item: T) => Promise<U>) {
  const limit = Number(values["at-once"]);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 48) throw new Error("Use --at-once with 1 to 48.");
  if (!list.length) throw new Error("No matching cases.");
  let next = 0;
  const results: U[] = [];
  async function worker() {
    while (next < list.length) {
      const index = next++;
      results[index] = await work(list[index]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  if (values.save) await Bun.write(values.save, JSON.stringify(results, null, 1));
  return results;
}

const about = (list: number[]) => {
  return `median ${median(list).toFixed(0)} s, longest ${Math.max(...list).toFixed(0)} s`;
};
const available = values.workflows
  ? workflows.map((w) => w.task.name)
  : names(values.reasons ? "reasons" : "cases").sort();
for (const name of positionals) if (!available.includes(name)) throw new Error(`Unknown case: ${name}`);
const selected = positionals.length ? positionals : available;
if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY to run live evaluations.");
if (
  [values.reasons, values.families, values.repairs, values.workflows].filter(Boolean).length > 1 ||
  ((values.workflows || values.repairs || values.reasons) && values.plain)
)
  throw new Error(
    "Choose one of --reasons, --families, --repairs and --workflows. Use --plain only for reviews.",
  );

function selectedTrials() {
  return selected.flatMap((name) => {
    const known = read<Case>("cases", name);
    if (!positionals.length && values.set !== "all" && known.set !== values.set) return [];
    if (values.repairs && !probes[name]) {
      if (positionals.length) throw new Error(`No repair check for ${name}`);
      return [];
    }
    if (values.families && !known.incomplete && !positionals.length) return [];
    return trials(name, known, !!(values.families || values.repairs));
  });
}

if (values.workflows) {
  if (!positionals.length && values.set !== "all" && values.set !== "tune")
    throw new Error("All workflows are development cases. Use --set tune or --set all.");
  const jobs = selected.map((name, i) => ({
    work: workflows.find((w) => w.task.name === name)!,
    assistedFirst: i % 2 === 1,
  }));
  const results = await inParallel(jobs, ({ work, assistedFirst }) =>
    workflow(work, (snapshot, stopAt) => review(snapshot, undefined, stopAt), assistedFirst),
  );
  summarizeWorkflows(results);
  if (
    results.some(
      (p) =>
        p.assisted.first.advice?.unfinished.length ||
        [p.alone, p.assisted].some((a) => [a.first, a.next].some((s) => s.steps.at(-1)?.error)),
    )
  )
    process.exitCode = 2;
} else if (values.repairs) {
  const results = await inParallel(selectedTrials(), async (trial) => {
    using fixture = prepare(trial);
    using snapshot = freeze(fixture.root);
    const { name, variant, known } = trial;
    const edit = editor(name, snapshot);
    const alone = await edit();
    const advice = await review(snapshot, known);
    const assisted = await edit(advice);
    return { name, variant, alone, assisted, advice };
  });
  summarizeRepairs(results);
  if (results.some((p) => p.alone.error || p.assisted.error || p.advice.unfinished.length))
    process.exitCode = 2;
} else if (values.reasons) {
  const results = await inParallel(selected, runReason);
  let right = 0;
  for (const { name, known, verdict } of results) {
    if ("unfinished" in verdict) process.exitCode = 2;
    const good = "stands" in verdict && verdict.stands !== known.accept;
    if (good) right++;
    const said =
      "stands" in verdict
        ? `${verdict.stands ? "refused" : "accepted"}${verdict.stands || verdict.checked ? "" : " (not verified)"}: ${verdict.why}`
        : verdict.unfinished;
    console.log(
      `${good ? "✓" : "✗"} ${name}, should be ${known.accept ? "accepted" : "refused"}\n    ${said}`,
    );
  }
  console.log(
    `\n${right} of ${results.length} right, ${about(results.map(({ seconds }) => seconds))}, $${results.reduce((sum, { cost }) => sum + cost, 0).toFixed(2)}`,
  );
} else {
  const results = await inParallel(selectedTrials(), runCase);
  const counted = values.plain ? (["visible"] as const) : stages;
  const problems = results.flatMap((r) => r.outcomes);
  const clean = results.filter((r) => !r.expected.length);
  const completed = (r: (typeof results)[number]) => !r.unfinished.length && !r.errors.length;
  const passed = (r: (typeof results)[number]) =>
    completed(r) &&
    (r.expected.length
      ? r.outcomes.every((o) => o.visible === "caught")
      : !r.reports.coordinator.length && !r.reports.visible.length);
  for (const r of results) {
    console.log(
      `\n${passed(r) ? "✓" : "✗"} ${r.name}${values.families ? "/" + r.variant : ""} (${r.seconds.toFixed(1)}s, $${r.cost.toFixed(3)})`,
    );
    for (const item of r.outcomes)
      console.log(
        "  " + item.contract + "  " + counted.map((stage) => stage + " " + item[stage]).join(" → "),
      );
    for (const missed of r.unmatched) console.log("  Unmatched: " + missed.text);
    for (const result of r.decisions)
      if (
        result.stage === "visible" &&
        result.answer &&
        !(result.answer.cause && result.answer.consequence && result.answer.fix)
      )
        console.log("  " + result.answer.why);
    for (const why of [...r.unfinished, ...r.errors]) console.log("  Unfinished: " + why);
    if (r.resolution)
      console.log(
        `  After scripted repair: ${r.resolution.clear ? "clear" : "unresolved"} in ${r.resolution.seconds.toFixed(1)}s total, $${r.resolution.cost.toFixed(3)}`,
      );
  }
  const hits = (stage: (typeof stages)[number]) => problems.filter((p) => p[stage] === "caught").length;
  console.log(`\nAuthor saw usable advice for ${hits("visible")} of ${problems.length} planted problems.`);
  if (!values.plain)
    console.log(
      `Before display: reviewer ${hits("reviewer")}, checker ${hits("checker")}, coordinator ${hits("coordinator")}.`,
    );
  console.log(
    `Clean changes: ${clean.filter(passed).length} of ${clean.length}.\nVisible issues: ${results.flatMap((r) => r.reports.visible).length}, ${results.flatMap((r) => r.unmatched).length} unmatched.`,
  );
  if (values.families) {
    const groups = [...Map.groupBy(results, (r) => r.name).values()];
    console.log(
      `Families with all three catches and a clean fix: ${groups.filter((group) => group.every(passed)).length} of ${groups.length}.`,
    );
  }
  const unfinished = results.filter((r) => !completed(r)).length;
  console.log(
    `Unfinished: ${unfinished}. Reviews: ${about(results.map((r) => r.seconds))}, $${results.reduce((sum, r) => sum + r.cost, 0).toFixed(3)}. Grading: $${results.reduce((sum, r) => sum + r.gradingCost, 0).toFixed(3)}.`,
  );
  if (unfinished) process.exitCode = 2;
}
