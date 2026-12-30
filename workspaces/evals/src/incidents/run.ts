import { parseArgs } from "node:util";
import { inParallel } from "../parallel.ts";
import { diagnosticLabels } from "../report.ts";
import { incomplete } from "../turn.ts";
import { resolve } from "node:path";
import { report } from "./report.ts";
import { certify, selectIncidents, type Case } from "./cases.ts";
import { compare, follow, validate, type Pair } from "./experiment.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    set: { type: "string" },
    report: { type: "string" },
    baseline: { type: "string" },
    certify: { type: "boolean" },
    partial: { type: "boolean" },
    from: { type: "string" },
    follow: { type: "string" },
    "at-once": { type: "string", default: "3" },
    save: { type: "string" },
  },
});
if ([values.certify, values.from, values.follow, values.report, values.partial].filter(Boolean).length > 1)
  throw new Error("Choose one of --certify, --partial, --from, --follow and --report.");
if (values.baseline && !values.report) throw new Error("Use --baseline with --report.");
async function load(path: string): Promise<Pair[]> {
  return Bun.file(path).json() as Promise<Pair[]>;
}
if (values.report) {
  if (positionals.length || values.set || values.save) throw new Error("Use --report with saved files only.");
  console.log(report(await load(values.report), values.baseline ? await load(values.baseline) : undefined));
  process.exit(0);
}

const source = values.from ?? values.follow;
if (source && values.save && resolve(source) === resolve(values.save))
  throw new Error("Save the new run to a different file.");
const originals = source ? await load(source) : [];
const names = positionals.length ? positionals : originals.map((p) => p.name);
if (source && (values.set || !originals.length)) throw new Error("Choose a set or a nonempty saved run.");
const selected = selectIncidents(values.set, names, !!values.partial);
if (!values.certify && selected.some((task) => task.review))
  throw new Error("Run review drafts with incidents/sessions.ts.");
function prior(task: Case) {
  const pair = originals.find((p) => p.name === task.name);
  if (!pair) throw new Error(`No saved draft for ${task.name}`);
  return validate(task, pair);
}
if (source) selected.forEach(prior);
if (!values.certify && !process.env.OPENROUTER_API_KEY)
  throw new Error("Set OPENROUTER_API_KEY or use --certify to check the fixtures.");
if (values.certify) {
  const results = await inParallel(
    selected,
    async (task) => {
      const result = await certify(task);
      console.log(`${task.name}: ${result.valid ? "verified" : "check the test"}`);
      return result;
    },
    values,
  );
  if (results.some((r) => !r.valid)) process.exitCode = 2;
} else if (values.follow) {
  const results = await inParallel(
    selected.filter((t) => t.next?.length),
    async (task) => {
      const result = await follow(task, prior(task));
      console.log(
        `${task.name}: ${result.trials.filter((t) => t.passed).length}/${result.trials.length} follow-ups passed`,
      );
      return result;
    },
    values,
  );
  const matched = results.flatMap((r) =>
    r.trials.filter(
      (t) => !r.trials.some((other) => other.request === t.request && (!other.starting || other.already)),
    ),
  );
  for (const [origin, label] of Object.entries({ ...diagnosticLabels, upstream: "Upstream" })) {
    const comparable = matched.filter((t) => t.origin === origin);
    console.log(
      `${label}: ${comparable.filter((t) => t.passed).length}/${comparable.length} passed from comparable starting points.`,
    );
  }
} else {
  const jobs = selected.map((task, i) => ({ task, assistedFirst: i % 2 === 1 }));
  const results = await inParallel(
    jobs,
    async ({ task, assistedFirst }) => {
      const saved = values.from ? prior(task) : undefined;
      const pair = await compare(task, assistedFirst, saved, values.partial);
      console.log(
        `${pair.name}: ${diagnosticLabels.alone} ${pair.alone.passed ? "pass" : "fail"}, ${diagnosticLabels.assisted} ${pair.assisted.passed ? "pass" : "fail"}`,
      );
      return pair;
    },
    values,
  );
  console.log(report(results));
  if (results.some(({ assisted, alone }) => incomplete([assisted.advice], [assisted, alone])))
    process.exitCode = 2;
}
