import { codemode } from "./distribution/codemode.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { adoption } from "./distribution/adoption.ts";
import { identity, metadata } from "./distribution/artifacts.ts";
import { install, manifest, project } from "./distribution/isolation.ts";
import { latency } from "./distribution/latency.ts";

const root = realpathSync(mkdtempSync("/tmp/tenet-standalone-"));
let installed: string;
let digest: string | undefined;
let timings: ReturnType<typeof latency> | undefined;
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
  if (path && commit && digest && runtime && timings) {
    const result = { ...metadata(commit, digest), runtime, latencyMs: timings };
    writeFileSync(path, JSON.stringify(result) + "\n", { flag: "wx" });
  }
});

test("copied binary matches the candidate and resolves all embedded packs", () => {
  digest = identity(installed, project(installed));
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

test("standalone warm launches stay bounded", () => {
  // The launch budget excludes creation of the OS sandbox.
  timings = latency(project(installed, "direct"));
}, 120_000);
