import { codemode } from "./distribution/codemode.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { adoption } from "./distribution/adoption.ts";
import { identity, metadata } from "./distribution/artifacts.ts";
import {
  cancel,
  install,
  manifest,
  missingTools,
  mixedHistory,
  project,
  recovery,
} from "./distribution/isolation.ts";
import { latency } from "./distribution/latency.ts";

const root = realpathSync(mkdtempSync("/tmp/tenet-standalone-"));
let installed: string;
let digest: string | undefined;
let timings: ReturnType<typeof latency> | undefined;
let finding: number | undefined;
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
  if (path && commit && digest && runtime && timings && typeof finding === "number") {
    const result = { ...metadata(commit, digest), runtime, latencyMs: { ...timings, finding } };
    writeFileSync(path, JSON.stringify(result) + "\n", { flag: "wx" });
  }
});

test("copied binary matches the candidate and resolves all embedded packs offline", () => {
  digest = identity(installed, project(installed));
});

test("offline semantic check runs embedded QuickJS and drains Pi telemetry", () => {
  runtime = codemode(installed);
}, 30_000);

test("only the first sync changes the repository and status leaves no history", () => {
  adoption(project(installed));
});

test("embedded Oxc proves a violation alongside tool gaps and ask preserves the seal", () => {
  finding = mixedHistory(project(installed));
}, 60_000);

test("invalid adoption fails explicitly and preserves the authored configuration", () => {
  const { cwd, run, write } = project(installed);
  write("tenet.toml", 'version = "invalid"');
  const before = manifest(cwd);
  const { stdout } = run(3, "status", "--json");
  expect(JSON.parse(stdout)).toMatchObject({ schema: "tenet.error/1", exit: 3 });
  expect(JSON.parse(stdout).message).toContain("tenet.toml");
  expect(manifest(cwd)).toEqual(before);
});

test("offline Python still verifies package boundaries", () => {
  missingTools(project(installed), "main.py", "value = 1\n", "python@1#package-boundaries", [
    "ruff",
    "ty",
  ]);
}, 60_000);

test("offline Rust still verifies unsafe containment", () => {
  missingTools(project(installed), "lib.rs", "pub fn send() {}", "rust@1#unsafe-containment", [
    "cargo",
    "clippy",
    "rustfmt",
  ]);
}, 60_000);

test("SIGINT cancels active verification without touching production", async () => {
  // Deliver SIGINT to Tenet itself, outside the Bubblewrap process supervisor.
  await cancel(project(installed, "direct"));
}, 20_000);

test("cold verification recovers after removal of all local history", () => {
  recovery(project(installed));
}, 90_000);

test("standalone warm launches stay bounded and rechecks match cold verification", () => {
  // The launch budget excludes creation of the OS sandbox.
  timings = latency(project(installed, "direct"));
}, 420_000);
