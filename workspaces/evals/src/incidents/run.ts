import { parseArgs } from "node:util";
import { inParallel } from "../parallel.ts";
import { resolve } from "node:path";
import { report } from "./report.ts";
import { certify, incidents, type Case } from "./cases.ts";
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
const available = incidents();
const names = positionals.length ? positionals : source ? originals.map((p) => p.name) : [];
if (values.set && (source || names.length)) throw new Error("Choose a set, named cases or a saved run.");
if (new Set(names).size !== names.length) throw new Error("Select each incident only once.");
const selected =
  source || names.length
    ? names.map((name) => {
        const task = available.find((t) => t.name === name);
        if (!task) throw new Error(`Unknown incident: ${name}`);
        return task;
      })
    : available.filter((t) => values.set === "all" || t.set === (values.set ?? "tune"));
function prior(task: Case) {
  const pair = originals.find((p) => p.name === task.name);
  if (!pair) throw new Error(`No saved draft for ${task.name}`);
  return validate(task, pair);
}
if (source) selected.forEach(prior);
if (values.partial && selected.some((t) => t.set !== "tune"))
  throw new Error("Partial fixes are available only on the development set.");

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
  for (const origin of ["alone", "assisted", "upstream"]) {
    const comparable = matched.filter((t) => t.origin === origin);
    console.log(
      `${origin}: ${comparable.filter((t) => t.passed).length}/${comparable.length} passed from comparable starting points.`,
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
        `${pair.name}: unaided ${pair.alone.passed ? "pass" : "fail"}, assisted ${pair.assisted.passed ? "pass" : "fail"}`,
      );
      return pair;
    },
    values,
  );
  console.log(report(results));
  if (
    results.some(
      (p) =>
        p.assisted.advice?.unfinished.length || p.assisted.steps.at(-1)?.error || p.alone.steps.at(-1)?.error,
    )
  )
    process.exitCode = 2;
}
