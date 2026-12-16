import { Effect, Schema } from "effect";
import type { Span } from "./model.ts";
import { posix } from "node:path";
import { shellSteps, type Redirect, type Command } from "./commands.ts";
import { GraphParseError } from "./errors.ts";

export type EmbeddedProgram = {
  at: Span;
  language: string;
  substantial: boolean;
  checked: boolean;
  endLine: number;
};
const interpreter = /^(?:python[\d.]*|node|bun|ruby|perl|deno|bash|zsh|sh)$/u;

function substantial(body: string) {
  return (
    /\b(?:def|function|class|for|while|elif|switch|case|if|JSON\.parse|json\.loads?|open|writeFile\w*|unlink|publish|gzip|tarfile|zipfile|shutil|pathlib)\b|=>/u.test(
      body,
    ) || body.split("\n").filter((line) => /^\s*[^\s#]/u.test(line)).length >= 8
  );
}

function flagWidth(bin: string, arg: string) {
  if ((bin === "deno" || bin === "bun") && arg === "run") return 1;
  if (/^(?:-r|--require|--import|--loader|--config|-X|-W)$/u.test(arg)) return 2;
  if (/^(?:--input-type=.+|--experimental-[\w=-]+|--no-[\w-]+|--strict)$/u.test(arg)) return 1;
  if (bin.startsWith("python") && /^-[uBIEOSqvx]+$/u.test(arg)) return 1;
  if (/^(?:ba|z)?sh$/u.test(bin) && /^-[euxs]+$/u.test(arg)) return 1;
  return 0;
}

function programArgument(argv: string[], bin: string) {
  for (let i = 1; i < argv.length;) {
    const arg = argv[i] ?? "";
    if (arg === "--") return i + 1;
    const width = flagWidth(bin, arg);
    if (!width) return i;
    i += width;
  }
  return argv.length;
}
function stdin(argv: string[], bin: string) {
  if (!interpreter.test(bin)) return;
  const first = argv[programArgument(argv, bin)];
  if (first === "-") return bin;
  if (!first && !/^(?:deno|bun)$/u.test(bin)) return bin;
  return;
}

function passThrough(bin: string, argv: string[]) {
  return bin === "cat" && (!argv[1] || argv.includes("-"));
}

type Document = Redirect["body"];
function descriptors(input: Document, redirects: Redirect[]) {
  const files = new Map<string, Document>([["0", input]]);
  for (const item of redirects) {
    const { fd, op, word, body } = item;
    if (op === "<&" || op === ">&") files.set(fd, files.get(word));
    else files.set(fd, body);
  }
  return files;
}

function heredocs(parsed: ReturnType<typeof shellSteps>, programs: EmbeddedProgram[]) {
  let input: Document;
  for (const { command, redirects, pipe } of parsed.steps) {
    const { argv, at } = command;
    const files = descriptors(input, redirects);
    const doc = files.get("0");
    input = undefined;
    if (!doc) continue;
    const bin = posix.basename(argv[0] ?? "");
    if (pipe && !files.has("1") && passThrough(bin, argv)) input = doc;
    if (/[\x24\x60]/u.test(bin))
      parsed.gaps.push(at.path + ":" + at.line + " dynamic heredoc consumer");
    const language = stdin(argv, bin);
    if (language)
      programs.push({
        language,
        at: doc.at,
        endLine: doc.endLine,
        substantial: substantial(doc.text),
        checked: false,
      });
  }
}

export function payload(text: string, at: Span, cwd: string, ignored = false, language = "sh") {
  const programs: EmbeddedProgram[] = [];
  const lines = text.split("\n");
  if (!/^(?:ba|z)?sh\b/u.test(language)) {
    programs.push({
      at,
      language,
      substantial: substantial(text),
      checked: false,
      endLine: at.line + lines.length - 1,
    });
    return { commands: [], programs, gaps: new Array<string>() };
  }
  const parsed = shellSteps(text, at, cwd, ignored);
  heredocs(parsed, programs);
  const { gaps } = parsed;
  const commands = parsed.steps.map((s) => s.command).filter((c) => c.argv.length);
  inline(commands, programs);
  return { commands, programs, gaps };
}
function inline(commands: Command[], programs: EmbeddedProgram[]) {
  for (const { argv, at: site } of commands) {
    const lang = posix.basename(argv[0] ?? "");
    if (!interpreter.test(lang)) continue;
    const flag = programArgument(argv, lang);
    if (!/^(-e|-c|--eval)$/u.test(argv[flag] ?? "") || argv[flag - 1] === "--") continue;
    const code = argv[flag + 1] ?? "";
    programs.push({
      at: site,
      language: lang,
      substantial: substantial(code),
      checked: false,
      endLine: site.line,
    });
  }
}

const Common = {
  uses: Schema.optionalKey(Schema.String),
  "continue-on-error": Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  if: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  with: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
};
const Step = Schema.Struct({
  ...Common,
  run: Schema.optionalKey(Schema.String),
  shell: Schema.optionalKey(Schema.String),
  "working-directory": Schema.optionalKey(Schema.String),
});
const Job = Schema.Struct({
  ...Common,
  steps: Schema.optionalKey(Schema.Array(Step)),
  strategy: Schema.optionalKey(Schema.Struct({ matrix: Schema.optionalKey(Schema.Unknown) })),
});
const Workflow = Schema.Struct({ jobs: Schema.Record(Schema.String, Job) });
export type Action = { at: Span; uses: string; inputs: Readonly<Record<string, unknown>> };
export type WorkflowFacts = {
  path: string;
  actions: Action[];
  commands: Command[];
  programs: EmbeddedProgram[];
  gaps: string[];
};

function matrix(job: typeof Job.Type, run: string) {
  const field = /\$\{\{\s*matrix\.(\w+)\s*\}\}/u.exec(run);
  if (!field?.[1]) return [run];
  const schema = Schema.Record(Schema.String, Schema.Array(Schema.String));
  const values = job.strategy?.matrix;
  if (!Schema.is(schema)(values)) return [run];
  return values[field[1]]?.map((v) => run.replaceAll(field[0], v)) ?? [run];
}

function runnable(step: typeof Step.Type, job: typeof Job.Type) {
  return !!step.run && job.if !== false && step.if !== false;
}
function inspectJob(result: WorkflowFacts, job: typeof Job.Type, locate: (key: string) => Span) {
  for (const step of [job, ...(job.steps ?? [])]) {
    if (step.uses)
      result.actions.push({ at: locate(step.uses), uses: step.uses, inputs: step.with ?? {} });
    if (!("run" in step) || !runnable(step, job)) continue;
    const at = locate(step.run.trim().split("\n")[0] ?? "run:");
    const ignored = [job, step].some((s) => s["continue-on-error"] === true);
    for (const command of matrix(job, step.run)) {
      const block = payload(command, at, step["working-directory"] ?? ".", ignored, step.shell);
      result.commands.push(...block.commands);
      result.programs.push(...block.programs);
      result.gaps.push(...block.gaps);
    }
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
  for (const job of Object.values(data.jobs)) inspectJob(result, job, locate);
  return result;
});
