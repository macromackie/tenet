import { codemode } from "./distribution/codemode.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adoption } from "./distribution/adoption.ts";
import { identity, metadata } from "./distribution/artifacts.ts";
import {
  cancel,
  install,
  manifest,
  missingTools,
  mixedHistory,
  project,
  report,
  recovery,
  type Project,
} from "./distribution/isolation.ts";
import { latency } from "./distribution/latency.ts";
import { commit } from "./fixture.ts";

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

test("standalone check and ask fail fast without OPENROUTER_API_KEY", () => {
  const { cwd, run } = project(installed, "unauthenticated");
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
});

test("offline semantic check runs embedded QuickJS and drains Pi telemetry", () => {
  runtime = codemode(installed);
}, 30_000);

test("only the first sync changes the repository and status leaves no history", () => {
  adoption(project(installed));
});

test("embedded Oxc proves a violation alongside tool gaps and ask preserves the seal", () => {
  finding = mixedHistory(project(installed));
}, 240_000);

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

function timedAudit({ run }: Project, name: "cold" | "warm" | "fresh") {
  const flags = name === "fresh" ? ["--fresh"] : [];
  const { stdout, ms } = run(2, "check", "--all", "--json", ...flags);
  const result = report(stdout);
  console.error(
    `[distribution] ${name} audit ${ms.toFixed(1)} ms`,
    JSON.stringify(result.diagnostics?.prePublication),
  );
  return result;
}

function analysis(r: ReturnType<typeof report>) {
  return r.diagnostics?.prePublication?.analysis;
}

function phase<T>(name: string, action: () => T) {
  const start = performance.now();
  try {
    return action();
  } finally {
    console.error(`[distribution] ${name} ${(performance.now() - start).toFixed(1)} ms`);
  }
}

function outcomes(r: ReturnType<typeof report>) {
  const verdict = (state: string) => (state === "unchanged" ? "pass" : state);
  return {
    plan: r.plan,
    rows: r.rows.map(({ id, state }) => [id, verdict(state)]),
    claims: r.claims.map(({ id, state, covered }) => [id, verdict(state), covered]),
    findings: r.findings,
    gaps: r.gaps,
    samples: r.maintenance?.samples,
    decisions: r.maintenance?.results,
    complete: r.complete,
    exit: r.exit,
  };
}

test("independent CLI audits reuse analysis without parsing and --fresh bypasses summaries", () => {
  const repo = phase("fixture creation", () => project(installed));
  const { cwd, run, write } = repo;
  phase("sync", () => run(0, "sync"));
  phase("fixture files", () => {
    write("src/index.ts", 'import {send} from "./mail"; send()');
    write("src/mail.ts", "export function send() { return true }");
    write(
      ".contracts/mail/CONTRACT.md",
      [
        "---",
        "id: mail",
        "kind: function",
        "owner: team",
        'governs: ["src/mail.ts"]',
        "---",
        "## Delivery {#delivery}",
        "Send once.",
      ].join("\n"),
    );
  });
  phase("Git setup and commit", () => commit(cwd));
  const summaries = join(cwd, ".tenet/v2/summaries");
  const cold = timedAudit(repo, "cold");
  expect(analysis(cold)?.parses).toBeGreaterThan(0);
  expect(phase("cold summaries", () => manifest(summaries)).size).toBeGreaterThan(0);
  const warm = timedAudit(repo, "warm");
  expect(warm.replayedFrom).toBeNull();
  expect(analysis(warm)?.summaryHits).toBeGreaterThan(0);
  expect(analysis(warm)?.parses).toBe(0);
  const saved = phase("warm summaries", () => manifest(summaries));
  const fresh = timedAudit(repo, "fresh");
  phase("summary verification", () => {
    expect(analysis(fresh)?.summaryHits).toBe(0);
    expect(analysis(fresh)?.parses).toBeGreaterThan(0);
    expect(manifest(summaries)).toEqual(saved);
    expect(outcomes(warm)).toEqual(outcomes(cold));
    expect(outcomes(fresh)).toEqual(outcomes(cold));
  });
}, 420_000);

test("standalone warm launches stay bounded and rechecks match cold verification", () => {
  // The launch budget excludes creation of the OS sandbox.
  timings = latency(project(installed, "direct"));
}, 420_000);
