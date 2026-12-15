import { Effect, Schema } from "effect";
import { afterEach, beforeEach, expect, test, spyOn } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  readdirSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import errorSchema from "../schemas/error.schema.json";
import statusSchema from "../schemas/status.schema.json";
import { version } from "../package.json";
import { main, parse, type Exit } from "../src/cli/index.ts";
import * as contracts from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { openHistory } from "../src/storage/index.ts";

const ajv = new Ajv2020({ strict: true });
const validError = ajv.compile(errorSchema),
  validStatus = ajv.compile(statusSchema);
const path = ".contracts/design/CONTRACT.md";
const current = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const legacy = "[budget]\nusd = 0\n[pack]\nuse = []";
const policy =
  '---\nid: design\nkind: machine\nowner: team\ngoverns: ["src/**"]\n---\n## Design {#api}\nUse clear names.';
const check = "check --all --mechanical";
let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "tenet-fast-status-"));
  git("init", "-q", "--template=");
});
afterEach(() => rmSync(cwd, { recursive: true }));
function git(...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return result.stdout.toString().trim();
}
function commit() {
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
  return git("rev-parse", "HEAD");
}
function write(file: string, text: string) {
  const dest = join(cwd, file);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, text);
}
function fixture() {
  write("tenet.toml", current);
  write(path, policy);
  write("src/a.ts", "export const a=42;");
}
async function invoke(command: string, expected: Exit = 0) {
  let stdout = "",
    stderr = "";
  const io = {
    cwd: () => cwd,
    out: (s: string) => (stdout += s),
    err: (s: string) => (stderr += s),
  };
  const code = await Effect.runPromise(main([...command.split(" "), "--json"], version, io));
  expect(code, stderr + stdout.slice(0, 250)).toBe(expected);
  expect(stdout.trim().split("\n")).toHaveLength(1);
  const value: unknown = JSON.parse(stdout);
  if (code === 3) expect(validError(value), ajv.errorsText(validError.errors)).toBeTrue();
  if (command.startsWith("status") && !command.includes("--run") && code !== 3)
    expect(validStatus(value), ajv.errorsText(validStatus.errors)).toBeTrue();
  return { value, stderr, stdout };
}
const decode = Schema.decodeUnknownSync(E.CheckReport);

test("clean repository status works with inaccessible history and strict discovery rejects a stale scope", async () => {
  fixture();
  write("generated/types.ts", "export const type = 4;");
  commit();
  const { value, stderr } = await invoke(check + " --base HEAD");
  const report = decode(value);
  expect(stderr).toMatch(/Preparing.*Checking.*Sealing/su);
  const history = await Effect.runPromise(openHistory(cwd));
  const latest = await Effect.runPromise(history.latestSummary());
  expect(latest).toMatchObject({ run: report.run, coverage: report.coverage, exit: 0 });
  expect(latest?.repository).toBeDefined();
  const trace = join(cwd, ".tenet/runs", report.run, "traces.jsonl");
  expect(statSync(trace).size).toBeLessThanOrEqual(65536);
  const records = readFileSync(trace, "utf8");
  expect(records).toContain('"dropped":');
  expect(records).not.toContain('"name":"tenet.kernel.query"');
  write(".tenet/index.sqlite", "unreadable");
  write(".tenet/runs/" + report.run + "/report.json", "unreadable");
  const repository = { freshness: "current", last_run: { run: report.run }, contracts: 1 };
  const discover = spyOn(contracts, "openProject");
  try {
    expect((await invoke("status")).value).toMatchObject({ repository, snapshot: report.snapshot });
    expect(discover).not.toHaveBeenCalled();
    await invoke("status --strict");
    expect(discover).toHaveBeenCalled();
  } finally {
    discover.mockRestore();
  }
  rmSync(join(cwd, "generated/types.ts"));
  const changed = {
    freshness: "changed",
    next_action: expect.stringContaining("tenet check --mechanical --all"),
  };
  expect((await invoke("status")).value).toMatchObject({ repository: changed });
  git("restore", "generated/types.ts");
  write("src/new.ts", "export const b=0;");
  expect((await invoke("status")).value).toMatchObject({ repository: changed });
  rmSync(join(cwd, "src/new.ts"));
  write(path, policy.replace("src/**", "missing/**"));
  expect((await invoke("status --strict", 1)).value).toMatchObject({
    repository: { health: { empty_scopes: ["design"] } },
  });
  git("restore", path);
  write(".tenet/latest-summary", "{}");
  expect(await Effect.runPromise(history.latestSummary())).toBeNull();
  expect((await invoke("status")).value).toMatchObject({
    repository: { contracts: 1, freshness: "unknown", last_run: null },
  });
});

test("a file overlay alone has no disk verdict and retains its recheck command", async () => {
  fixture();
  write(".gitignore", ".tenet/\nedits.json\n");
  commit();
  write("edits.json", JSON.stringify([{ path: "src/a.ts", text: "export const a=43;" }]));
  const clause = "universal@1#file-ceiling";
  const flags = "--base HEAD --overlay @edits.json --clause " + clause;
  const overlay = decode((await invoke(check + " " + flags)).value);
  expect(overlay).toMatchObject({ overlay: true, overlay_file: "edits.json", clauses: [clause] });
  const result = (await invoke("status")).value;
  expect(result).toMatchObject({
    repository: {
      last_run: null,
      freshness: "unknown",
      last_overlay_run: { run: overlay.run, overlay: true },
      next_action: expect.stringContaining("--base HEAD --overlay @edits.json --clause"),
    },
  });
  const disk = decode((await invoke(check)).value);
  expect((await invoke("status")).value).toMatchObject({
    repository: {
      last_run: { run: disk.run },
      last_overlay_run: { run: overlay.run },
      freshness: "current",
    },
  });
});

test("virtual comparisons keep the last disk check current and preserve replay inputs", async () => {
  fixture();
  write(".gitignore", ".tenet/\n");
  commit();
  const disk = decode((await invoke(check + " --base HEAD")).value);
  const edits = [{ path: "src/routeTree.gen.ts", text: "export{};" }];
  const args = check + " --base HEAD --overlay " + JSON.stringify(edits);
  const overlay = decode((await invoke(args)).value);
  expect(overlay.snapshot).not.toBe(disk.snapshot);
  for (const cmd of ["status", "status --strict"]) {
    expect((await invoke(cmd)).value).toMatchObject({
      repository: {
        freshness: "current",
        last_run: { run: disk.run, base: "HEAD" },
        last_overlay_run: {
          run: overlay.run,
          overlay: true,
          base: "HEAD",
          next_action: expect.stringContaining("--base HEAD --overlay -"),
        },
      },
    });
  }
  expect((await invoke("status --run " + overlay.run)).value).toEqual(overlay);
  write("src/a.ts", "export const a=1;");
  expect((await invoke("status")).value).toMatchObject({
    repository: {
      freshness: "changed",
      next_action: expect.stringContaining("--base HEAD"),
    },
  });
});

test("a legacy base keeps its revision and migration checks preserve the comparison gap", async () => {
  write("tenet.toml", legacy);
  const revision = commit();
  fixture();
  expect((await invoke(check, 3)).value).toMatchObject({
    code: "legacy_config",
    side: "base",
    revision,
    path: "tenet.toml",
  });
  const report = decode((await invoke(check + " --head-only", 2)).value);
  expect(report).toMatchObject({ comparison: "head-only", coverage: { unverified: 1 } });
  expect(
    report.obligations.some((o) => o.scope === "comparison" && o.outcome === "unverified"),
  ).toBeTrue();
  write("src/a.ts", "export const a=1;\n" + "// More\n".repeat(340));
  const broken = decode((await invoke(check + " --head-only --trace --include-excluded", 1)).value);
  expect(broken.coverage.violated).toBeGreaterThan(0);
  expect(broken.coverage.unverified).toBeGreaterThan(0);
  const dir = join(cwd, ".tenet/runs", broken.run);
  expect(statSync(join(dir, "traces.jsonl")).size).toBeLessThanOrEqual(8388608);
  expect(readFileSync(join(dir, "traces.jsonl"), "utf8")).toContain('"name":"tenet.kernel.query"');
  const before = readFileSync(join(dir, "report.json"), "utf8");
  const replay = "status --run " + broken.run;
  const compact = decode((await invoke(replay, 1)).value);
  const requested = broken.obligations.filter((r) => r.outcome !== "excluded");
  expect(compact).toEqual({ ...broken, obligations: requested });
  expect(broken.obligations.length).toBe(compact.coverage.applicable);
  expect(requested.length).toBe(compact.coverage.requested);
  expect((await invoke(replay + " --no-replay-exit --include-excluded")).value).toEqual(broken);
  expect(readFileSync(join(dir, "report.json"), "utf8")).toBe(before);
  write(".tenet/runs/" + broken.run + "/report.json", "{}");
  await invoke(replay + " --no-replay-exit", 3);
});

test("strict discovery and sync surface blocking legacy inputs without rewriting configuration", async () => {
  await invoke("status --strict", 1);
  write("tenet.toml", legacy);
  await invoke("status --strict", 1);
  for (const [cmd, exit] of [
    ["sync --dry-run", 0],
    ["sync", 1],
  ] as const) {
    const { value } = await invoke(cmd, exit);
    expect(value).toMatchObject({ written: false, blocking_conflicts: expect.any(Array) });
    expect(readFileSync(join(cwd, "tenet.toml"), "utf8")).toBe(legacy);
  }
  fixture();
  write(".contracts/old/CONTRACT.md", "---\nname: mail\n---\n# Mail");
  await invoke("status --strict", 1);
});

test("argument and operational failures produce a single versioned JSON error", async () => {
  for (const [flag, hint] of [
    ["--budget", "TENET_MAX_USD"],
    ["--private", "--mechanical"],
  ] as const) {
    const { value } = await invoke("check " + flag, 3);
    expect(value).toMatchObject({ code: "usage", hint: expect.stringContaining(hint) });
  }
  await invoke("status --run missing --no-replay-exit", 3);
  fixture();
  await invoke(check + " --clause universal@1#nonexistent", 3);
  write("tenet.toml", "[invalid");
  expect((await invoke(check, 3)).value).toMatchObject({ side: "head", path: "tenet.toml" });
});

test("ambiguous and malformed requests never start a check", async () => {
  const invalid = [
    "other",
    "check --unknown",
    "check --clause universal@1#file-ceiling,",
    "check --base",
    "check --head-only --all",
    "check --head-only --mechanical",
    "check --all --mechanical --head-only --base main",
    "status --include-excluded",
    "status --no-replay-exit",
    "check a --base main",
    "check --all a",
    "check --json --format json",
    "check --format xml",
    "check --format --json",
    "status a b",
    "status a --run R1",
    "status --format github",
    "sync --format sarif",
    "sync a",
  ].map((s) => s.split(" "));
  for (const value of [
    "{",
    "{}",
    "[null]",
    '[{"path":"a","text":3}]',
    '[{"path":"a","text":null,"extra":1}]',
  ])
    invalid.push(["check", "--overlay", value]);
  for (const args of invalid) {
    const error = await Effect.runPromise(Effect.flip(parse(args)));
    expect(error._tag).toBe("CliUsageError");
    let diagnostic = "";
    const io = { cwd: () => cwd, err: (s: string) => (diagnostic += s), out: () => {} };
    expect(await Effect.runPromise(main(args, version, io))).toBe(3);
    expect(diagnostic).toContain("--help");
  }
  expect(readdirSync(cwd)).toEqual([".git"]);
});
