import { Effect, Schema } from "effect";
import type { Span } from "../syntax/file-schema.ts";
import type { Command } from "./shell-commands.ts";
import { payload, type EmbeddedProgram } from "./embedded-programs.ts";
import { GraphParseError } from "../syntax/errors.ts";
import { directory } from "./mise-discovery.ts";

const options = {
  shell: Schema.optionalKey(Schema.String),
  "working-directory": Schema.optionalKey(Schema.String),
};
const defaults = Schema.optionalKey(
  Schema.Struct({ run: Schema.optionalKey(Schema.Struct(options)) }),
);
const env = Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown));
const Common = {
  env,
  uses: Schema.optionalKey(Schema.String),
  "continue-on-error": Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  if: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  with: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
};
const Step = Schema.Struct({
  ...Common,
  run: Schema.optionalKey(Schema.String),
  ...options,
});
const Job = Schema.Struct({
  ...Common,
  defaults,
  "runs-on": Schema.optionalKey(Schema.Unknown),
  steps: Schema.optionalKey(Schema.Array(Step)),
  strategy: Schema.optionalKey(Schema.Struct({ matrix: Schema.optionalKey(Schema.Unknown) })),
});
const Workflow = Schema.Struct({ defaults, env, jobs: Schema.Record(Schema.String, Job) });
type Action = { at: Span; uses: string; inputs: Readonly<Record<string, unknown>> };
export type WorkflowFacts = {
  path: string;
  actions: Action[];
  commands: Command[];
  programs: EmbeddedProgram[];
  gaps: string[];
};

const scalar = Schema.Union([Schema.String, Schema.Number, Schema.Boolean]);
const matrixEntries = Schema.Array(Schema.Record(Schema.String, scalar));
type MatrixRow = Record<string, string>;

function entries(raw: unknown) {
  if (!Schema.is(matrixEntries)(raw) || raw.length > 256) return [];
  return raw.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value)])),
  );
}

function matrix(job: typeof Job.Type) {
  const values = job.strategy?.matrix;
  if (!Schema.is(Schema.Record(Schema.String, Schema.Unknown))(values)) return [{}];
  const { include, exclude, ...dimensions } = values;
  let rows: MatrixRow[] = [{}];
  for (const [key, items] of Object.entries(dimensions)) {
    if (!Schema.is(Schema.Array(scalar))(items) || rows.length * items.length > 256) return [{}];
    rows = rows.flatMap((row) => items.map((item) => ({ ...row, [key]: String(item) })));
  }
  const excluded = entries(exclude);
  const filtered = rows.filter(
    (row) => !excluded.some((match) => Object.entries(match).every(([k, v]) => row[k] === v)),
  );
  return includeRows(filtered, entries(include), dimensions);
}
function includeRows(
  filtered: MatrixRow[],
  additions: MatrixRow[],
  dimensions: Record<string, unknown>,
) {
  if (!Object.keys(dimensions).length && additions.length) return additions;
  const extra: MatrixRow[] = [];
  for (const addition of additions) {
    const compatible = filtered.filter((row) =>
      Object.entries(addition).every(([k, v]) => !Object.hasOwn(dimensions, k) || v === row[k]),
    );
    if (!compatible.length) extra.push(addition);
    for (const row of compatible) Object.assign(row, addition);
  }
  return [...filtered, ...extra];
}

type Defaults = NonNullable<typeof Workflow.Type.defaults>["run"];
type JobSpec = typeof Job.Type;
type StepSpec = typeof Step.Type;

function inherited(step: StepSpec, job: JobSpec, workflow: Defaults) {
  const effective = { ...workflow, ...job.defaults?.run, ...step };
  const dir = effective["working-directory"] ?? ".";
  const shell = effective.shell ?? "bash";
  return { dir, shell };
}
function context(id: string, job: JobSpec, step: StepSpec, row: Record<string, string>) {
  const artifacts = job.steps?.filter((s) => s.uses?.includes("artifact")).map((s) => s.with) ?? [];
  return {
    job: id,
    matrix: JSON.stringify([job.strategy?.matrix, row]),
    predicate: JSON.stringify([job, step].map((item) => predicate(item.if, row))),
    artifacts: JSON.stringify(artifacts),
    runner: JSON.stringify(job["runs-on"] ?? null),
  };
}
function predicate(condition: typeof Step.Type.if, row: Record<string, string>) {
  if (typeof condition !== "string") return condition === false ? false : null;
  const match = /^(?:\$\{\{\s*)?matrix\.([\w-]+)\s*([!=]=)\s*['"]([^'"]+)['"](?:\s*\}\})?$/u.exec(
    condition.trim(),
  );
  const value = match?.[1] && row[match[1]];
  if (!match || value === undefined) return condition;
  return (value === match[3]) === (match[2] === "==") ? null : false;
}

function runStep(
  result: WorkflowFacts,
  id: string,
  job: JobSpec,
  step: StepSpec,
  defaults: Defaults,
  at: Span,
) {
  if (!step.run) return;
  const ignored = [job, step].some((s) => s["continue-on-error"] === true);
  const { dir, shell } = inherited(step, job, defaults);
  for (const row of matrix(job)) {
    const expand = (text: string) =>
      text.replaceAll(
        /\$\{\{\s*matrix\.([\w-]+)\s*\}\}/gu,
        (match, key: string) => row[key] ?? match,
      );
    if ([step, job].some((item) => predicate(item.if, row) === false)) continue;
    const env = Object.fromEntries(
      Object.entries({ ...job.env, ...step.env }).map(([k, v]) => [k, expand(String(v))]),
    );
    const location = expand(dir);
    const temp = /^\$\{\{\s*runner\.temp\s*\}\}(?=\/|$)/u;
    const cwd = temp.test(location)
      ? directory("$RUNNER_TEMP", location.replace(temp, "."))
      : directory(".", location);
    const interpreter = expand(shell);
    if (!cwd || interpreter.includes("$")) {
      result.gaps.push(at.path + ":" + at.line + " unresolved working directory or shell");
      if (interpreter.includes("$")) continue;
    }
    const block = payload(expand(step.run), at, cwd ?? "$", ignored, interpreter);
    const execution = context(id, job, step, row);
    for (const command of block.commands)
      result.commands.push({ ...command, env: { ...env, ...command.env }, context: execution });
    result.programs.push(...block.programs);
    result.gaps.push(...block.gaps);
  }
}

function inspectJob(
  result: WorkflowFacts,
  id: string,
  job: JobSpec,
  defaults: Defaults,
  locate: (key: string) => Span,
) {
  for (const step of [job, ...(job.steps ?? [])]) {
    if (step.uses)
      result.actions.push({ at: locate(step.uses), uses: step.uses, inputs: step.with ?? {} });
    if (!("run" in step) || !step.run) continue;
    const at = locate(step.run.trim().split("\n")[0] ?? "run:");
    runStep(result, id, job, step, defaults, at);
  }
}

export const workflow = Effect.fnUntraced(function* (path: string, text: string) {
  const invalid = () => new GraphParseError({ message: path + ": invalid workflow" });
  const raw = yield* Effect.try({ try: (): unknown => Bun.YAML.parse(text), catch: invalid });
  const data = yield* Schema.decodeUnknownEffect(Workflow)(raw).pipe(Effect.mapError(invalid));
  const result: WorkflowFacts = { path, actions: [], commands: [], programs: [], gaps: [] };
  const lines = text.split("\n");
  let cursor = 0;
  function locate(key: string) {
    let i = lines.findIndex((s, j) => j >= cursor && s.includes(key));
    if (i < 0) i = lines.findIndex((s) => s.includes(key));
    if (i >= cursor) cursor = i + 1;
    return { path, line: Math.max(0, i) + 1, column: 1 };
  }
  for (const [id, job] of Object.entries(data.jobs))
    inspectJob(
      result,
      id,
      { ...job, env: { ...data.env, ...job.env } },
      data.defaults?.run,
      locate,
    );
  return result;
});
