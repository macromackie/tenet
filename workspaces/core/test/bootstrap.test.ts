import { Effect, Schema } from "effect";
import { SpanRecord } from "../src/kernel/index.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import ask from "../schemas/ask.schema.json";
import check from "../schemas/check.schema.json";
import sync from "../schemas/sync.schema.json";
import error from "../schemas/error.schema.json";
import status from "../schemas/status.schema.json";
import { commands, parse as decode } from "../src/cli/index.ts";

test("command surface, defaults, scope and output selection", async () => {
  const parse = (args: string[]) => Effect.runSync(decode(args));
  const check = ["check", "--all", "--mechanical"];
  expect(commands.map((c) => c.name)).toEqual(["check", "status", "sync", "ask"]);
  for (const arg of ["-h", "--help", "help"]) expect(parse([arg])).toEqual({ cmd: "help" });
  for (const arg of ["-V", "--version"]) expect(parse([arg])).toEqual({ cmd: "version" });
  expect(parse([])).toEqual({ cmd: "status", path: null, strict: false, format: "text" });
  expect(parse(["check"])).toMatchObject({
    scope: "changed",
    mode: "full",
    base: null,
    overlay: [],
  });
  expect(parse(["check", "--base", "HEAD"])).toMatchObject({ base: "HEAD", scope: "changed" });
  expect(parse([...check, "--json"])).toEqual(parse([...check, "--format", "json"]));
  expect(parse(["sync", "--dry-run", "--json"])).toMatchObject({ dryRun: true, format: "json" });
  const overlay = [
    { path: "a", text: "" },
    { path: "b", text: null },
  ];
  expect(
    await Effect.runPromise(decode(["check", "a", "b", "--overlay", JSON.stringify(overlay)])),
  ).toMatchObject({
    scope: ["a", "b"],
    overlay,
  });
  expect(parse(["ask", "R1/F1", "why?"])).toEqual({
    cmd: "ask",
    target: "R1/F1",
    question: "why?",
    format: "text",
  });
});

const validator = new Ajv2020({ strict: true });
for (const schema of [check, status, ask, sync, error]) {
  test(`${schema.$id} compiles as strict JSON Schema 2020-12`, () => {
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    const validate = validator.compile(schema);
    expect(validate({ schema: schema.$id })).toBe(false);
  });
}

const core = join(import.meta.dir, "..");
const binary = join(core, "bin/tenet");
const root = mkdtempSync(join(tmpdir(), "tenet-standalone-"));
const installed = join(root, "tenet");

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeAll(() => {
  const built = statSync(binary, { throwIfNoEntry: false })?.mtimeMs;
  const sources = new Bun.Glob("src/**/*").scanSync({ cwd: core, onlyFiles: false });
  const inputs = ["build.ts", "package.json", "../../bun.lock", "../../mise.toml", ...sources];
  if (!built || inputs.some((path) => statSync(join(core, path)).mtimeMs > built)) {
    if (process.env.TENET_RELEASE_RECORD) throw new Error("Missing or stale release binary");
    const build = Bun.spawnSync([process.execPath, "run", "build"], { cwd: core });
    expect(build.exitCode, build.stderr.toString()).toBe(0);
  }
  copyFileSync(binary, installed);
}, 30_000);

test("standalone version and help work with an empty PATH and leave HOME untouched", () => {
  const before = readdirSync(root);
  const run = standaloneCommand(root);
  expect(run(0, "--version").trim()).toBe(version);
  expect(run(0, "--help")).toContain("tenet");
  expect(readdirSync(root)).toEqual(before);
}, 30_000);

function standaloneCommand(cwd: string) {
  return (expected: number, ...args: string[]) => {
    const child = Bun.spawnSync([installed, ...args], {
      cwd,
      env: { PATH: "", HOME: cwd },
      timeout: 15_000,
    });
    expect(child.exitCode, child.stderr.toString()).toBe(expected);
    return child.stdout.toString();
  };
}

test("standalone check accepts large overlays from a file or stdin and reports input errors", () => {
  const cwd = mkdtempSync(join(root, "overlay-"));
  writeFileSync(
    join(cwd, "tenet.toml"),
    'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"',
  );
  const file = join(root, "edits.json");
  const edits = JSON.stringify([{ path: "large.ts", text: "//" + "x".repeat(300000) }]);
  writeFileSync(file, edits);
  function run(value: string, stdin: string, exit: number) {
    const args = ["check", "--all", "--mechanical", "--json", "--overlay", value];
    const child = Bun.spawnSync([installed, ...args], { cwd, stdin: Buffer.from(stdin) });
    expect(child.exitCode, child.stderr.toString()).toBe(exit);
    return JSON.parse(child.stdout.toString());
  }
  const result = run("@../edits.json", "", 0);
  expect(result).toMatchObject({
    overlay: true,
    obligations: expect.arrayContaining([expect.objectContaining({ subject: "large.ts" })]),
  });
  expect(run("-", edits, 0)).toMatchObject({ snapshot: result.snapshot, overlay: true });
  for (const input of ["@missing", "-"])
    expect(run(input, "[{}]", 3)).toMatchObject({ schema: "tenet.error/1", exit: 3 });
}, 30000);

test("command help needs neither a repository nor a command argument", () => {
  const run = standaloneCommand(root);
  const before = readdirSync(root);
  for (const spec of commands) {
    const full = run(0, spec.name, "--help");
    expect(run(0, spec.name, "-h")).toEqual(full);
    expect(full).toContain("tenet " + spec.name);
    for (const option of spec.options) expect(full).toContain(option.name);
  }
  expect(run(3, "unknown", "--help")).toBe("");
  expect(readdirSync(root)).toEqual(before);
});

function checkSpans(root: string, report: unknown) {
  const { run } = Schema.decodeUnknownSync(Schema.Struct({ run: Schema.String }))(report);
  const path = join(root, ".tenet", "runs", run, "traces.jsonl");
  const decode = Schema.decodeSync(Schema.fromJsonString(SpanRecord));
  const spans = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => decode(line));
  const roots = spans.filter((span) => span.parentSpanId === null);
  expect(roots).toMatchObject([{ name: "tenet.cli.check", attributes: { run, "exit.code": 2 } }]);
  const traceId = roots[0]?.traceId;
  if (!traceId) throw Error("Missing trace ID");
  expect(statSync(path).size).toBeLessThanOrEqual(65536);
  expect(spans.every((span) => span.traceId === traceId)).toBe(true);
  expect(roots[0]?.attributes).toMatchObject({
    queries: expect.any(Number),
    dropped: expect.any(Number),
  });
  expect(spans.map((span) => span.name)).toContain("tenet.storage.publishRun");
  expect(spans.map((span) => span.name)).not.toContain("tenet.kernel.query");
}

test("standalone Oxc works without installed JS dependencies and reports missing native tools", () => {
  const cwd = join(root, "repo");
  const run = standaloneCommand(cwd);
  try {
    mkdirSync(cwd);
    writeFileSync(
      join(cwd, "index.ts"),
      "export function request(url: string) { return fetch(url); }",
    );
    run(0, "--help");
    writeFileSync(
      join(cwd, "tsconfig.json"),
      '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
    );
    run(0, "sync");
    const guide: unknown = JSON.parse(run(0, "status", "index.ts", "--json"));
    expect(validator.validate(status, guide)).toBe(true);
    expect(guide).toMatchObject({ mode: "guide", guide: { effects: ["network"] } });
    const placement = run(0, "status", "index.ts");
    expect(placement).not.toContain("typescript@1#explicit-exports");
    expect(placement).toContain("typescript@1");
    const result: unknown = JSON.parse(run(2, "check", "--all", "--mechanical", "--json"));
    checkSpans(cwd, result);
    expect(validator.validate(check, result)).toBe(true);
    expect(result).toMatchObject({
      complete: false,
      coverage: { unverified: 3 },
      obligations: expect.arrayContaining([
        expect.objectContaining({ subject: "index.ts#request", outcome: "holds" }),
        expect.objectContaining({
          clause: "typescript@1#tsc",
          outcome: "unverified",
          reason: expect.stringContaining("Missing tool"),
        }),
      ]),
    });
    writeFileSync(
      join(cwd, "tenet.toml"),
      'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"\n',
    );
    const embedded: unknown = JSON.parse(run(0, "check", "--all", "--mechanical", "--json"));
    expect(embedded).toMatchObject({ complete: true, coverage: { unverified: 0 } });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 30_000);

test("standalone full checks retain offline semantic gaps alongside embedded proofs", () => {
  const cwd = join(root, "offline");
  const dir = join(cwd, ".contracts", "api");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(cwd, "index.ts"), "export const enabled = true;");
  writeFileSync(
    join(cwd, "tenet.toml"),
    'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"\n',
  );
  writeFileSync(
    join(dir, "CONTRACT.md"),
    '---\nid: api\nkind: package\nowner: team\ngoverns: ["index.ts"]\n---\n## Enable by default {#enabled}',
  );
  const run = standaloneCommand(cwd);
  const result: unknown = JSON.parse(run(2, "check", "--all", "--format", "json"));
  expect(validator.validate(check, result)).toBe(true);
  expect(result).toMatchObject({
    mode: "full",
    complete: false,
    cost_usd: 0,
    coverage: { unverified: 1, violated: 0 },
    obligations: expect.arrayContaining([
      expect.objectContaining({ clause: "universal@1#file-ceiling", outcome: "holds" }),
      expect.objectContaining({
        clause: "api#enabled",
        outcome: "unverified",
        reason: "Semantic review requires a configured model provider",
      }),
    ]),
  });
});

test("SIGINT interrupts verification, drains the run and exits 130", async () => {
  const cwd = join(root, "interrupted");
  mkdirSync(cwd);
  writeFileSync(
    join(cwd, "tenet.toml"),
    'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"\n',
  );
  for (let i = 0; i < 80; i++) writeFileSync(join(cwd, i + ".ts"), "export const enabled = true;");
  const child = Bun.spawn([installed, "check", "--all", "--mechanical", "--format", "jsonl"], {
    cwd,
    env: { PATH: "", HOME: root },
    stdout: "pipe",
    stderr: "pipe",
  });
  try {
    const reader = child.stdout.getReader();
    const { value } = await reader.read();
    if (!value) throw Error(await new Response(child.stderr).text());
    child.kill("SIGINT");
    const chunks = [value];
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      chunks.push(chunk.value);
    }
    const output = Buffer.concat(chunks).toString();
    expect(await child.exited).toBe(130);
    const last = output.trim().split("\n").at(-1) ?? "";
    const event = Schema.decodeSync(
      Schema.fromJsonString(Schema.Struct({ run: Schema.String, type: Schema.Literal("result") })),
    )(last);
    const dir = join(cwd, ".tenet", "runs", event.run);
    expect(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))).toMatchObject({
      end: "cancelled",
    });
    const trace = readFileSync(join(dir, "traces.jsonl"), "utf8").trim().split("\n");
    expect(JSON.parse(trace.at(-1) ?? "")).toMatchObject({
      name: "tenet.cli.check",
      status: "interrupted",
      attributes: { "exit.code": 130 },
    });
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
}, 15000);
