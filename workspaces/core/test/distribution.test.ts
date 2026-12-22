import { Schema } from "effect";
import { quickOutput } from "../src/cli/index.ts";
import { codemode } from "./distribution/codemode.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { adoption } from "./distribution/adoption.ts";
import { identity, metadata } from "./distribution/artifacts.ts";
import { install, manifest, project } from "./distribution/isolation.ts";

const root = realpathSync(mkdtempSync("/tmp/tenet-standalone-"));
let installed: string;
let digest: string | undefined;
let runtime: ReturnType<typeof codemode> | undefined;

beforeAll(() => {
  if (process.env.TENET_RELEASE_REQUIRE_OS_SANDBOX === "1") {
    expect(process.env.TENET_RELEASE_SANDBOX).toBe("1");
  }
  installed = install(root);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  const path = process.env.TENET_RELEASE_RECORD;
  const commit = process.env.TENET_RELEASE_COMMIT;
  if (path && commit && digest && runtime) {
    const result = { ...metadata(commit, digest), runtime };
    writeFileSync(path, JSON.stringify(result) + "\n", { flag: "wx" });
  }
});

test("copied binary matches the candidate, detects TypeScript effects and resolves all embedded packs", () => {
  const fixture = project(installed);
  fixture.write(
    "index.ts",
    'import { readFileSync } from "node:fs";\nexport const read = readFileSync;\n',
  );
  const { stdout } = fixture.run(0, "status", "index.ts", "--json");
  expect(JSON.parse(stdout).guide.effects).toContain("fs");
  digest = identity(installed, fixture);
});

test("standalone check and ask fail fast without OPENROUTER_API_KEY or positive limits", () => {
  const { cwd, run } = project(installed);
  const before = manifest(cwd);
  for (const cmd of ["check", "ask"] as const) {
    const { stdout } = run(3, cmd, ...(cmd === "ask" ? ["R1/F1"] : []), "--json");
    expect(JSON.parse(stdout)).toMatchObject({
      schema: "tenet.error/1",
      exit: 3,
      message: expect.stringContaining("OPENROUTER_API_KEY is required"),
    });
  }
  expect(manifest(cwd)).toEqual(before);

  for (const limit of ["TENET_MAX_TOKENS", "TENET_MAX_USD", "TENET_MAX_WALL_MS"] as const) {
    const limited = project(installed, "isolated", {
      OPENROUTER_API_KEY: "present",
      [limit]: "0",
    });
    const snapshot = manifest(limited.cwd);
    for (const cmd of ["check", "ask"] as const) {
      const { stdout } = limited.run(3, cmd, ...(cmd === "ask" ? ["R1/F1"] : []), "--json");
      expect(JSON.parse(stdout)).toMatchObject({
        schema: "tenet.error/1",
        exit: 3,
        message: expect.stringContaining("Expected a positive limit for " + limit),
      });
    }
    expect(manifest(limited.cwd)).toEqual(snapshot);
  }
});

test("embedded QuickJS and Pi telemetry qualification passes inside the sandbox", () => {
  runtime = codemode(installed);
}, 30_000);

test("only the first sync changes the repository and status leaves no history", () => {
  adoption(project(installed));
});

test("invalid adoption fails explicitly and preserves the authored configuration", () => {
  const { cwd, run, write } = project(installed);
  write("tenet.toml", 'version = "invalid"');
  const before = manifest(cwd);
  const { stdout } = run(3, "status", "--json");
  expect(JSON.parse(stdout)).toMatchObject({ schema: "tenet.error/1", exit: 3 });
  expect(JSON.parse(stdout).message).toContain("tenet.toml");
  expect(manifest(cwd)).toEqual(before);
});

test("warm standalone --help meets the sub-50ms p95 startup target", () => {
  const runHelp = () => {
    const start = performance.now();
    const out = Bun.spawnSync([installed, "--help"], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
      env: { PATH: "", HOME: root },
    });
    const elapsedMs = performance.now() - start;
    expect(out.exitCode).toBe(0);
    return elapsedMs;
  };
  runHelp();
  const samples = Array.from({ length: 10 }, runHelp).sort((a, b) => a - b);
  const p95 = samples[Math.ceil(samples.length * 0.95) - 1] ?? Infinity;
  expect(p95).toBeLessThan(50);
});

test("the standalone executable spawns its private analysis child without Bun or history", () => {
  const { cwd, write, run } = project(installed, "probe", { OPENROUTER_API_KEY: "parent-only" });
  write("fixture.ts", 'import { x } from "./other"; export const y = x;');
  write("other.ts", "export const x = 1;");
  const before = manifest(cwd);
  const { stderr } = run(0, "status", "--json");
  const record = /^tenet\.analysis (.+)$/mu.exec(stderr);
  expect(record, stderr).toBeTruthy();
  const proof = Schema.Struct({ type: Schema.Literal("complete"), summaryCount: Schema.Natural });
  const result = Schema.decodeUnknownSync(Schema.fromJsonString(proof))(record?.[1]);
  expect(result.summaryCount).toBeGreaterThan(0);
  expect(manifest(cwd)).toEqual(before);
  const flagged = project(installed, "direct", { TENET_ANALYSIS_WORKER: "1" });
  expect(quickOutput(["--help"], "")).toBe(flagged.run(0, "--help").stdout);
  flagged.run(3, "analysis-worker");
}, 30000);
