import { Effect, Fiber, Cause, Exit as FxExit, Layer } from "effect";
import { afterEach, expect, mock, spyOn, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import schema from "../schemas/check.schema.json";
import { main, parse, type Exit } from "../src/cli/index.ts";
import * as provider from "../src/cli/review.ts";
import type { CheckReport } from "../src/evidence/index.ts";
import * as sandbox from "../src/sandbox/index.ts";

const validate = new Ajv2020({ strict: true }).compile<CheckReport>(schema);
const preview = ["check", "--all", "--reshape"];
const prepare = mock(sandbox.prepare);
const layer = Layer.succeed(sandbox.SandboxService, { prepare });
const roots: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "tenet-preview-"));
  roots.push(root);
  mkdirSync(join(root, "utils"));
  writeFileSync(join(root, "utils/z.ts"), 'export {}; eval("1");\n' + "// filler\n".repeat(301));
  writeFileSync(join(root, "a.ts"), 'import "./b"; import "./utils/z"; eval("2");');
  writeFileSync(join(root, "b.ts"), 'import "./a"; eval("3");');
  return root;
}

afterEach(() => {
  mock.restore();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function tree(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true }).map((entry) => {
    const path = join(entry.parentPath, entry.name);
    return [path, entry.isDirectory() ? null : readFileSync(path)];
  });
}

async function invoke(root: string, args: string[], expected: Exit) {
  let out = "";
  let err = "";
  const code = await Effect.runPromise(
    main(
      args,
      version,
      {
        cwd: () => root,
        out: (s) => (out += s),
        err: (s) => (err += s),
      },
      { sandbox: layer },
    ),
  );
  expect(code, err || out.slice(0, 300)).toBe(expected);
  return out;
}

test("an unadopted preview orders dependencies before their callers without touching the tree", async () => {
  const root = fixture();
  const before = tree(root);
  const options = spyOn(provider, "reviewOptions").mockReturnValue(Effect.succeed(undefined));
  const text = await invoke(root, preview, 1);
  expect(text).toStartWith("Architecture preview\n8 steps, ordered by dependency\n\n");
  expect(text).toMatch(
    /1\. Split utils\/z.ts.*\n2\. Move utils\/.*\n3\. Isolate.*\n4\. Break the cycle/u,
  );
  expect(text).toMatch(/7\. Nominate.*\n8\. Consider.*eval/u);
  expect(text).toEndWith("\n\nNo files changed. Run the preview again after each step.\n");
  expect(text).not.toContain("tenet ask");
  expect(tree(root)).toEqual(before);
  const history = join(root, ".tenet");
  mkdirSync(history);
  writeFileSync(join(history, "index.sqlite"), "unreadable history");
  const withHistory = tree(root);
  expect(await invoke(root, preview, 1)).toBe(text);
  const json = await invoke(root, [...preview, "--json"], 1);
  expect(tree(root)).toEqual(withHistory);
  rmSync(history, { recursive: true });
  expect(await invoke(root, preview, 1)).toBe(text);
  expect(await invoke(root, [...preview, "--json"], 1)).toBe(json);
  expect(prepare).not.toHaveBeenCalled();
  expect(options).not.toHaveBeenCalled();
  expect(tree(root)).toEqual(before);
});

test("machine previews keep ordered findings and advisory steps separate", async () => {
  const root = fixture();
  const before = tree(root);
  const format = (name: string) => invoke(root, [...preview, "--format", name], 1);
  const report: unknown = JSON.parse(await format("json"));
  if (!validate(report)) throw new Error(JSON.stringify(validate.errors));
  expect(report).toMatchObject({
    schema: "tenet.check/1",
    mode: "reshape",
    scope: "all",
    cost_usd: 0,
    complete: true,
    coverage: { violated: 4, unverified: 0 },
  });
  expect(report.findings.map((f) => f.path)).toEqual([
    "utils/z.ts",
    "utils/",
    "utils/z.ts",
    "a.ts",
    "a.ts",
    "b.ts",
  ]);
  const event: unknown = JSON.parse((await format("jsonl")).trim().split("\n").at(-1) ?? "");
  expect(event).toEqual({ schema: "tenet.event/1", run: report.run, type: "result", report });
  for (const name of ["github", "sarif"]) {
    const output = await format(name);
    expect(output).not.toContain("tenet ask");
    expect(output).toContain("utils/z.ts");
    if (name === "sarif") {
      const log: unknown = JSON.parse(output);
      expect(log).toMatchObject({ version: "2.1.0" });
    }
  }
  expect(tree(root)).toEqual(before);
});

test("cancelling a streaming preview leaves no history or successful terminal event", async () => {
  const root = fixture();
  const before = tree(root);
  let output = "";
  const fiber = Effect.runFork(
    main([...preview, "--format", "jsonl"], version, {
      cwd: () => root,
      out(line) {
        output += line;
        Effect.runFork(Fiber.interrupt(fiber));
      },
      err() {},
    }),
  );
  const exit = await Effect.runPromise(Fiber.await(fiber));
  expect(FxExit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  expect(output).toContain('"type":"progress"');
  expect(output).not.toContain('"type":"result"');
  expect(tree(root)).toEqual(before);
});

test("a nomination alone passes and unresolved imports leave a visible gap", async () => {
  const root = mkdtempSync(join(tmpdir(), "tenet-preview-"));
  roots.push(root);
  expect(await invoke(root, preview, 0)).toContain("1. Nominate");
  writeFileSync(join(root, "app.ts"), 'import "./missing";');
  const text = await invoke(root, preview, 2);
  expect(text).toContain("missing");
  expect(text).toMatch(/\d+ scans sharing 1 underlying gap/u);
});

test("reshape accepts only the entire working tree", async () => {
  expect(Effect.runSync(parse([...preview, "--json"]))).toEqual({
    cmd: "check",
    scope: "all",
    base: null,
    mode: "reshape",
    overlay: [],
    format: "json",
  });
  const root = fixture();
  const before = tree(root);
  for (const args of [
    ["check", "--reshape"],
    ["check", "--reshape", "--base", "HEAD"],
    [...preview, "--base", "HEAD"],
    [...preview, "--mechanical"],
    [...preview, "a.ts"],
    [...preview, "--overlay", "[]"],
  ])
    expect(await invoke(root, args, 3)).toBe("");
  expect(tree(root)).toEqual(before);
});

async function machine(root: string, exit: Exit) {
  const format = (name: string) => invoke(root, [...preview, "--format", name], exit);
  const report: unknown = JSON.parse(await format("json"));
  if (!validate(report)) throw new Error(JSON.stringify(validate.errors));
  const last: unknown = JSON.parse((await format("jsonl")).trim().split("\n").at(-1) ?? "");
  expect(last).toEqual({ schema: "tenet.event/1", run: report.run, type: "result", report });
  return report;
}

function empty() {
  const root = mkdtempSync(join(tmpdir(), "tenet-preview-"));
  roots.push(root);
  return root;
}

const policy =
  '---\nid: app\nowner: team\nkind: package\ngoverns: ["package.json"]\nexample: package.json\n---\n## App {#entry}';
test("same-path advice cannot hide an invalid manifest nomination in any format", async () => {
  const root = empty();
  mkdirSync(join(root, ".contracts/app"), { recursive: true });
  writeFileSync(join(root, ".contracts/app/CONTRACT.md"), policy);
  writeFileSync(join(root, "package.json"), '{"name":"app"}');
  const report = await machine(root, 1);
  expect(report.findings).toMatchObject([
    { path: "package.json", observed: expect.stringContaining("Invalid example") },
  ]);
  expect(report.obligations).toContainEqual(
    expect.objectContaining({
      scope: "repository",
      outcome: "violated",
      clause: "universal@1#reshape-examples",
    }),
  );
  const advice = report.obligations.filter((row) => row.scope === "advice");
  expect(JSON.stringify(advice)).toContain("Nominate");
  const github = await invoke(root, [...preview, "--format", "github"], 1);
  expect(github).toMatch(/::error .*package\.json/u);
  expect(github).toMatch(/::notice .*Nominate/u);
  const sarif: unknown = JSON.parse(await invoke(root, [...preview, "--format", "sarif"], 1));
  expect(sarif).toMatchObject({
    runs: [
      {
        results: [{ level: "error" }],
        invocations: [
          {
            toolExecutionNotifications: expect.arrayContaining([
              expect.objectContaining({ level: "note" }),
            ]),
          },
        ],
      },
    ],
  });
  const text = await invoke(root, preview, 1);
  expect(text).toMatch(/1\. Replace.*package\.json/u);
  expect(text).toMatch(/\d+\. Nominate/u);
});

test("unrelated gaps preserve graduation evidence for two mechanisms", async () => {
  const root = empty();
  for (const path of ["a.ts", "b.ts"])
    writeFileSync(
      join(root, path),
      "export {}; Bun.write('a', ''); Bun.write('b', ''); fetch('/a'); fetch('/b');",
    );
  writeFileSync(join(root, "other.ts"), "export {}; obj[key]();");
  const report = await machine(root, 2);
  expect(report.coverage.unverified).toBeGreaterThan(0);
  const scans = report.obligations.filter((row) => row.scope === "repository");
  expect(scans).toHaveLength(6);
  expect(scans.find((row) => row.clause.endsWith("#reshape-graduation"))?.outcome).toBe(
    "unverified",
  );
  const proposals = report.obligations.filter(
    (row) => row.scope === "advice" && row.clause.endsWith("#reshape-graduation"),
  );
  expect(proposals).toHaveLength(2);
  for (const mechanism of ["fs-write", "network"]) {
    const row = proposals.find((p) => p.subject.includes(mechanism));
    expect(JSON.parse(row?.subject ?? "")).toMatchObject({
      mechanism,
      paths: ["a.ts", "b.ts"],
      operations: expect.arrayContaining([
        expect.objectContaining({ kind: mechanism, path: "a.ts" }),
        expect.objectContaining({ kind: mechanism, path: "b.ts" }),
      ]),
      exclusions: ["unsafe/", "unsafe_/"],
    });
  }
});

test("both overlong functions retain their locations and proofs", async () => {
  const root = empty();
  const fn = (name: string) => "export function " + name + "(){\n" + "// line\n".repeat(57) + "}\n";
  writeFileSync(join(root, "a.ts"), fn("first") + fn("second"));
  const report = await machine(root, 1);
  expect(report.findings.map((f) => f.line)).toEqual([1, 60]);
  expect(new Set(report.findings.map((f) => f.fingerprint)).size).toBe(2);
  const text = await invoke(root, preview, 1);
  expect(text).toMatch(/1\. Split .*line 1 .*a.ts.*\n2\. Split .*line 60 /u);
});

test("a malformed committed policy cannot block preview of a repaired working tree", async () => {
  const root = empty();
  function git(...args: string[]) {
    const result = Bun.spawnSync(
      ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
      { cwd: root },
    );
    expect(result.exitCode, result.stderr.toString()).toBe(0);
  }
  git("init", "--quiet", "--template=");
  mkdirSync(join(root, ".contracts/app"), { recursive: true });
  const path = join(root, ".contracts/app/CONTRACT.md");
  writeFileSync(path, "malformed");
  git("add", ".");
  git("commit", "--quiet", "--no-gpg-sign", "-m", "broken");
  writeFileSync(path, policy.replace("example: package.json\n", ""));
  const repaired = await invoke(root, [...preview, "--json"], 0);
  git("commit", "-am", "fixed", "--quiet", "--no-gpg-sign");
  expect(await invoke(root, [...preview, "--json"], 0)).toBe(repaired);
});
