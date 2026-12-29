// Runs Tenet on changes with known answers. See ../README.md.
import { join } from "node:path";
import { inParallel } from "./parallel.ts";
import { incomplete } from "./turn.ts";
import { parseArgs } from "node:util";
import { loadContracts } from "@tenet/cli/contracts";
import { freeze } from "@tenet/cli/git";
import { type Finding, Memory, tenetFolder } from "@tenet/cli/memory";
import { judge } from "@tenet/cli/review";
import { type ModelChoice, MODELS, openReviewers } from "@tenet/cli/reviewer";
import { type Case, read, names, prepare, trials, type Trial } from "./cases.ts";
import { review } from "./review.ts";
import { grade, matches, stages } from "./grade.ts";
import { probes } from "./probes.ts";
import { editor, summarizeRepairs } from "./repair.ts";
import { median, summarizeWorkflows } from "./report.ts";
import { workflow } from "./workflows/run.ts";
import { findWorkflow, workflows } from "./workflows/sets.ts";
import { plainAgent } from "./plain-agent.ts";
import { stopIfDenied } from "./model.ts";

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

async function runCase(trial: Trial) {
  using fixture = prepare(trial);
  const { root, expected, also } = fixture;
  using snapshot = freeze(root);
  const { known, variant, name } = trial;
  const result = values.plain
    ? await plainAgent(snapshot, loadContracts(snapshot), values.plain)
    : await review(snapshot, models, values.families ? undefined : known.repair);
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
    const finding = { ...known.finding, number: 1, state: "open" as const, rule: "" };
    const [judged] = await judge([{ finding, reason: known.reason }], contract, {
      snapshot,
      memory: new Memory(folder, "eval"),
      reviewers,
    });
    const { verdict } = judged!;
    if ("unfinished" in verdict) stopIfDenied(verdict.unfinished);
    const cost = await reviewers.cost();
    return { name, known, verdict, cost, seconds: (performance.now() - started) / 1000 };
  } finally {
    await reviewers.close();
  }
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
    work: findWorkflow(name),
    assistedFirst: i % 2 === 1,
  }));
  const results = await inParallel(
    jobs,
    ({ work, assistedFirst }) =>
      workflow(work, (snapshot, stopAt) => review(snapshot, models, undefined, stopAt), assistedFirst),
    values,
  );
  summarizeWorkflows(results);
  if (
    results.some(({ assisted, alone }) =>
      incomplete([assisted.first.advice], [alone.first, alone.next, assisted.first, assisted.next]),
    )
  )
    process.exitCode = 2;
} else if (values.repairs) {
  const results = await inParallel(
    selectedTrials(),
    async (trial) => {
      using fixture = prepare(trial);
      using snapshot = freeze(fixture.root);
      const { name, variant } = trial;
      const edit = editor(name, snapshot);
      const alone = await edit();
      const advice = await review(snapshot, models);
      const assisted = await edit(advice);
      return { name, variant, alone, assisted, advice };
    },
    values,
  );
  summarizeRepairs(results);
  if (results.some((p) => p.alone.error || p.assisted.error || p.advice.unfinished.length))
    process.exitCode = 2;
} else if (values.reasons) {
  const results = await inParallel(selected, runReason, values);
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
  const results = await inParallel(selectedTrials(), runCase, values);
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
        "  " +
          item.contract +
          "  " +
          counted.map((stage) => stage + " " + item[stage]).join(" → ") +
          (item.delivered && item.visible !== "caught" ? " (caught by another contract)" : ""),
      );
    for (const missed of r.unmatched) console.log("  Unmatched: " + missed.text);
    for (const result of r.decisions)
      if (result.stage === "visible" && result.answer && !matches(result))
        console.log("  " + result.answer.why);
    for (const why of [...r.unfinished, ...r.errors]) console.log("  Unfinished: " + why);
    if (r.resolution)
      console.log(
        `  After scripted repair: ${r.resolution.clear ? "clear" : "unresolved"} in ${r.resolution.seconds.toFixed(1)}s total, $${r.resolution.cost.toFixed(3)}`,
      );
  }
  const hits = (stage: (typeof stages)[number]) => problems.filter((p) => p[stage] === "caught").length;
  const delivered = problems.filter((p) => p.delivered).length;
  console.log(
    `\nAuthor saw usable advice for ${delivered} of ${problems.length} planted problems. Expected contract: ${hits("visible")}.`,
  );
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
