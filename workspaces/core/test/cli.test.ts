import { Effect, Layer, Fiber, Cause, Exit as FxExit } from "effect";
import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import checkSchema from "../schemas/check.schema.json";
import statusSchema from "../schemas/status.schema.json";
import { exitCode, main, render, type Exit } from "../src/cli/index.ts";
import type { CheckReport } from "../src/evidence/index.ts";
import type { Status } from "../src/guide/index.ts";
import * as sandbox from "../src/sandbox/index.ts";
import { openHistory, openStore } from "../src/storage/index.ts";

const ajv = new Ajv2020({ strict: true });
const validCheck = ajv.compile<CheckReport>(checkSchema);
const validStatus = ajv.compile<Status>(statusSchema);
const check = ["check", "--all", "--mechanical"];
const source = "export function request(url: string) { return fetch(url); }";
const broken = "export {};\nconst result: number = 1;";
const temporary: string[] = [];

function directory() {
  const dir = fs.mkdtempSync(join(tmpdir(), "tenet-cli-"));
  temporary.push(dir);
  return dir;
}

let isolation = sandbox.SandboxLive;
afterEach(() => {
  isolation = sandbox.SandboxLive;
  for (const dir of temporary.splice(0)) fs.rmSync(dir, { recursive: true });
});

function repository(text = source) {
  const cwd = directory();
  const git = Bun.spawnSync(["git", "init", "--quiet", "--template="], { cwd });
  expect(git.exitCode, git.stderr.toString()).toBe(0);
  fs.writeFileSync(join(cwd, "index.ts"), text);
  return cwd;
}

function nativeTools() {
  const executed: string[] = [];
  isolation = Layer.succeed(sandbox.SandboxService, {
    prepare: (view, { argv: [name] }) =>
      Effect.succeed({
        identity: Bun.SHA256.hash(view.id + name, "hex"),
        run: () =>
          Effect.sync((): sandbox.Result => {
            executed.push(name);
            const stdout = name === "oxlint" ? '{"diagnostics":[],"number_of_files":1}' : "";
            return { end: "exit", code: 0, stdout, stderr: "", truncated: false };
          }),
      }),
  });
  return executed;
}

async function invoke(
  root: string,
  args: string[],
  expected: Exit = 0,
  receive?: (s: string, cancel: () => void) => void,
) {
  let out = "",
    err = "";
  function write(line: string) {
    out += line;
    receive?.(line, () => Effect.runFork(Fiber.interrupt(fiber)));
  }
  const io = { cwd: () => root, out: write, err: (s: string) => (err += s) };
  const fiber = Effect.runFork(main(args, version, io, { sandbox: isolation }));
  const exit = await Effect.runPromise(Fiber.await(fiber));
  if (FxExit.isFailure(exit)) expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  const code = FxExit.isSuccess(exit) ? exit.value : 130;
  expect(code, err || out.slice(0, 300)).toBe(expected);
  return { out, err };
}

function report(out: string) {
  const data: unknown = JSON.parse(out);
  if (!validCheck(data)) throw new Error(ajv.errorsText(validCheck.errors));
  return data;
}

async function saved(root: string) {
  const history = await Effect.runPromise(openHistory(root));
  const run = await Effect.runPromise(history.read(null));
  if (!run) throw new Error("Missing published check");
  return run;
}

async function adopt(root: string) {
  fs.writeFileSync(
    join(root, "tsconfig.json"),
    '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
  );
  await invoke(root, ["sync"]);
}

test("ask explains a saved finding", async () => {
  const root = repository(broken);
  await adopt(root);
  nativeTools();
  const { run } = report((await invoke(root, [...check, "--json"], 1)).out);
  expect((await invoke(root, ["ask", run + "/F1"])).out).toContain(run + "/F1");
});

test("status and previews leave no state and adoption preserves local policy", async () => {
  const root = repository();
  const config = join(root, "tenet.toml");
  expect((await invoke(root, [])).out).toContain("tenet sync");
  for (const [path, mode] of [
    ["", "repository"],
    ["index.ts", "guide"],
    ["next.ts", "hypothetical"],
  ]) {
    const args = ["status", "--json"];
    if (path) args.push(path);
    const data: unknown = JSON.parse((await invoke(root, args)).out);
    expect(validStatus(data)).toBe(true);
    expect(data).toMatchObject({ mode });
  }
  expect((await invoke(root, ["status", "--run", "R404"], 3)).err).toContain("R404");
  expect((await invoke(root, ["sync", "--dry-run"])).out).toContain("tsconfig.json");
  expect(fs.readdirSync(root).sort()).toEqual([".git", "index.ts"]);
  expect((await invoke(root, ["sync"], 1)).out).toContain("blocked");
  expect(fs.existsSync(config)).toBe(false);
  await adopt(root);
  const authored = "# local\n" + (await Bun.file(config).text());
  fs.writeFileSync(config, authored);
  expect((await invoke(root, ["sync"])).out).toContain("(unchanged)");
  expect(await Bun.file(config).text()).toBe(authored);
  expect(fs.existsSync(join(root, ".tenet"))).toBe(false);
});

function verifySarif(output: string, finding: CheckReport["findings"][number], first: CheckReport) {
  const physicalLocation = {
    artifactLocation: { uri: "index.ts" },
    region: { startLine: 1, startColumn: 1 },
  };
  const result = {
    ruleId: finding.clause,
    level: "error",
    message: { text: `${finding.message} · tenet ask ${finding.ask}` },
    properties: { guidance: finding.guidance },
    partialFingerprints: { "tenet/v1": finding.fingerprint },
    locations: [{ physicalLocation }],
  };
  const runs = [{ properties: { coverage: first.coverage }, results: [result] }];
  expect(JSON.parse(output)).toMatchObject({ version: "2.1.0", runs });
}

test("all formats preserve a published violation across replay, reuse and a cold restart", async () => {
  const root = repository(broken);
  await adopt(root);
  const executed = nativeTools();
  const args = [...check, "--format", "json"];
  const { out, err } = await invoke(root, args, 1);
  expect(err).toContain("Sealing");
  const first = report(out);
  const sealed = await saved(root);
  expect(out).toBe(sealed.bytes + "\n");
  const [finding] = first.findings;
  if (!finding) throw new Error("Expected a finding");
  expect(first.timing.first_diagnostic_ms).toBeLessThanOrEqual(first.timing.total_ms);
  const replay = ["status", "--run", first.run, "--format"];
  const sarif = await invoke(root, [...replay, "sarif"], 1);
  verifySarif(sarif.out, finding, first);
  expect(render(sealed, "text")).toContain(finding.ask);
  const title = finding.clause + " [" + finding.fingerprint.replace(":", "%3A") + "]";
  expect(render(sealed, "github")).toBe(
    `::error file=index.ts,line=1,col=1,title=${title}::${finding.message} · tenet ask ${finding.ask}\n`,
  );
  const findings = [{ ...finding, path: "a,b.ts", message: "50%\r\n::error::" }];
  const escaped = render({ ...sealed, report: { ...first, findings } }, "github");
  expect(escaped).toContain("file=a%2Cb.ts");
  expect(escaped).toEndWith(`::50%25%0D%0A::error:: · tenet ask ${finding.ask}\n`);
  for (const format of ["text", "json", "jsonl", "sarif", "github"] as const)
    expect((await invoke(root, [...replay, format], 1)).out).toBe(render(sealed, format));
  const repeat = await invoke(root, args, 1);
  const warm = report(repeat.out);
  expect(repeat.err).toMatch(/tsc .*hit/u);
  expect(first).toMatchObject({ native: { planned: 3, launched: 3, reused: 0, failed: 0 } });
  expect(warm).toMatchObject({ native: { planned: 3, launched: 0, reused: 3, failed: 0 } });
  expect(warm.coverage.reused).toBe(first.coverage.requested);
  expect(executed.sort()).toEqual(["oxfmt", "oxlint", "tsc"]);
  fs.rmSync(join(root, ".tenet"), { recursive: true });
  const cold = report((await invoke(root, args, 1)).out);
  expect(cold.obligations).toEqual(first.obligations);
  expect(cold.coverage).toEqual(first.coverage);
  expect(warm.findings[0]?.fingerprint).toBe(cold.findings[0]?.fingerprint);
});

test("streaming retains confirmed violations on cancellation and honors exit precedence", async () => {
  const root = repository(broken);
  await adopt(root);
  const { out } = await invoke(root, [...check, "--format", "jsonl"], 130, (s, c) => {
    if (s.includes('"outcome":"violated"')) c();
  });
  const run = await saved(root);
  const lines = out.trim().split("\n");
  const last = lines.pop();
  if (!last) throw new Error("Missing terminal event");
  const envelope = { schema: "tenet.event/2", run: run.report.run };
  const terminal: unknown = JSON.parse(last);
  expect(terminal).toEqual({ ...envelope, type: "result", report: run.report });
  if (!terminal || typeof terminal !== "object" || !("report" in terminal))
    throw new Error("Missing terminal report");
  expect(validCheck(terminal.report)).toBe(true);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines)
    expect(JSON.parse(line)).toMatchObject({ ...envelope, type: "progress" });
  expect(run.report.coverage.violated).toBeGreaterThan(0);
  expect(exitCode(run)).toBe(130);
  expect(exitCode({ ...run, manifest: { ...run.manifest, end: "failed" } })).toBe(3);
});

test("a violation outranks gaps and overlay edits stay virtual", async () => {
  const root = repository();
  await adopt(root);
  nativeTools();
  await invoke(root, check);
  const edits = [{ path: "other.ts", text: 'import "./missing.ts";' }];
  await invoke(root, [...check, "--overlay", JSON.stringify(edits)], 2);
  edits.push({ path: "index.ts", text: broken });
  const mixed = await invoke(root, [...check, "--overlay", JSON.stringify(edits)], 1);
  expect(mixed.out).toContain("unverified");
  expect(mixed.out.match(/index\.ts:1:1:/gu)).toHaveLength(1);
  expect(mixed.err).not.toContain("index.ts:1:1");
  expect(await Bun.file(join(root, "index.ts")).text()).toBe(source);
  expect(fs.existsSync(join(root, "other.ts"))).toBe(false);
});

test("ceiling filters select the same obligations without launching native tools", async () => {
  const root = repository();
  await adopt(root);
  const tools = nativeTools();
  const file = "universal@1#file-ceiling";
  const fn = "universal@1#function-ceiling";
  const args = [...check, "--json", "--clause"];
  for (const flags of [[file + "," + fn], [file, "--clause", fn]]) {
    const result = report((await invoke(root, [...args, ...flags])).out);
    expect(new Set(result.obligations.map((r) => r.clause))).toEqual(new Set([file, fn]));
    expect(result.obligations.every((r) => r.side === "head")).toBeTrue();
  }
  expect(tools).toEqual([]);
});

test("publication failure does not emit a success", async () => {
  const root = repository();
  await adopt(root);
  nativeTools();
  await Effect.runPromise(Effect.scoped(openStore(root)));
  using db = new Database(join(root, ".tenet", "index.sqlite"));
  db.run(
    "CREATE TRIGGER fail BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT, 'publication blocked'); END",
  );
  const result = await invoke(root, [...check, "--format", "jsonl"], 3);
  expect(result.out).not.toContain('"type":"result"');
  expect(result.err).toContain("publication blocked");
});

test("one inventory includes mechanical checks and semantic dispositions in both modes", async () => {
  const root = repository();
  nativeTools();
  await adopt(root);
  const dir = join(root, ".contracts", "sample");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    join(dir, "CONTRACT.md"),
    '---\nid: sample\nkind: function\nowner: team\ngoverns: ["index.ts"]\n---\n## Review {#review}\n',
  );
  const mechanical = report((await invoke(root, [...check, "--json"])).out);
  const full = report((await invoke(root, ["check", "--all", "--json"], 2)).out);
  expect(mechanical.coverage).toMatchObject({ excluded: 1, unverified: 0 });
  expect(full.coverage).toMatchObject({
    excluded: 0,
    unverified: 1,
    holds: mechanical.coverage.holds,
  });
  expect(full.obligations.find((row) => row.clause === "sample#review")?.reason).toContain(
    "Semantic",
  );
  const stream = await invoke(root, [...check, "--format", "jsonl"]);
  expect(stream.out).not.toContain('"outcome":"excluded"');
  const replay = await invoke(root, [
    "status",
    "--run",
    mechanical.run,
    "--json",
    "--include-excluded",
  ]);
  expect(report(replay.out).obligations.filter((row) => row.outcome === "excluded")).toHaveLength(
    1,
  );
});
