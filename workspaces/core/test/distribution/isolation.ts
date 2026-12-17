import { expect } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  copyFileSync,
  symlinkSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import schema from "../../schemas/check.schema.json";
import type { Exit } from "../../src/cli/index.ts";
import type { CheckReport } from "../../src/check/index.ts";

export const binary = join(import.meta.dir, "../../bin/tenet");
const validate = new Ajv2020({ strict: true }).compile<CheckReport>(schema);

function checkAncestors(directory: string) {
  for (let path = realpathSync(directory); ; path = dirname(path)) {
    for (const name of [".git", "node_modules"]) {
      expect(lstatSync(join(path, name), { throwIfNoEntry: false }), path).toBeUndefined();
    }
    if (path === dirname(path)) return;
  }
}

type Launch = { argv: string[]; cwd: string; timeout: number; env?: NodeJS.ProcessEnv };
function run({ argv, ...options }: Launch) {
  return Bun.spawnSync(argv, options);
}
function gitExecutable() {
  if (process.platform !== "darwin") return "/usr/bin/git";
  // The Apple shim tries to rebuild xcrun's cache on every launch inside the sandbox.
  const git = run({
    argv: ["/usr/bin/xcrun", "-f", "git"],
    cwd: "/",
    timeout: 5000,
    env: { PATH: "/usr/bin" },
  });
  expect(git.exitCode, git.stderr.toString()).toBe(0);
  const path = realpathSync(git.stdout.toString().trim());
  expect(path).toMatch(/^\/(Applications|Library)\/.+\/usr\/bin\/git$/u);
  return path;
}

export function install(root: string) {
  checkAncestors(root);
  const executable = join(root, "tenet");
  copyFileSync(binary, executable);
  for (const name of ["home", "tmp", "git-only"]) mkdirSync(join(root, name));
  symlinkSync(gitExecutable(), join(root, "git-only", "git"));
  return executable;
}

function sandbox(root: string, cwd: string) {
  if (process.platform === "darwin") {
    const resolved = realpathSync(root);
    const profile = [
      "(version 1)",
      "(deny default)",
      "(allow process-exec process-fork sysctl-read mach-lookup file-map-executable)",
      "(allow signal (target same-sandbox))",
      "(allow process-info* (target same-sandbox))",
      "(allow file-read*)",
      '(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
      `(allow file-read-data file-write* (subpath ${JSON.stringify(resolved)}))`,
      '(allow file-write* (literal "/dev/null") (literal "/dev/zero"))',
      "(deny network*)",
    ].join("\n");
    return ["/usr/bin/sandbox-exec", "-p", profile];
  }
  const system = ["/lib", "/lib64", "/usr/lib", "/usr/bin/env", "/usr/bin/git", "/etc/ld.so.cache"];
  const binds = system.filter(existsSync).flatMap((p) => ["--ro-bind", p, p]);
  const head = "/usr/bin/bwrap --unshare-all --die-with-parent --proc /proc --dev /dev".split(" ");
  return [...head, ...binds, "--bind", root, root, "--chdir", cwd, "--"];
}

export function project(
  executable: string,
  launch: "isolated" | "direct" | "probe" | "unauthenticated" = "isolated",
) {
  const root = dirname(executable);
  const cwd = mkdtempSync(join(root, "repo-"));
  checkAncestors(cwd);
  const env = [
    `/usr/bin/env`,
    `-i`,
    `HOME=${join(root, "home")}`,
    `TMPDIR=${join(root, "tmp")}`,
    `PATH=${join(root, "git-only")}`,
    `LANG=C`,
    `TZ=UTC`,
    ...(launch === "unauthenticated"
      ? []
      : ["OPENROUTER_API_KEY=sk-or-test-sandbox", "TENET_MAX_TOKENS=0"]),
    ...(launch === "probe" ? ["TENET_RELEASE_PROBE=1"] : []),
  ];
  const prefix =
    launch !== "direct" && process.env.TENET_RELEASE_SANDBOX === "1" ? sandbox(root, cwd) : [];
  const command = [...prefix, ...env, executable];
  function execute(expected: Exit, ...args: string[]) {
    const argv = [...command, ...args];
    const start = performance.now();
    const limit = process.platform === "darwin" && process.arch === "x64" ? 180_000 : 90_000;
    const child = run({ argv, cwd, timeout: process.env.CI ? limit : 30_000 });
    const ms = performance.now() - start;
    const stderr = child.stderr.toString();
    expect(
      child.exitCode,
      args.join(" ") + "\n" + stderr + child.stdout.toString().slice(0, 200),
    ).toBe(expected);
    return { stdout: child.stdout.toString(), stderr, ms };
  }
  function write(path: string, contents: string) {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
  return { cwd, command, run: execute, write };
}

export type Project = ReturnType<typeof project>;

export function manifest(root: string, omitHistory = false) {
  const files = new Map<string, string>();
  function scan(path: string) {
    const file = join(root, path);
    const stat = lstatSync(file, { bigint: true });
    const hash = stat.isFile() ? Bun.SHA256.hash(readFileSync(file), "hex") : "";
    files.set(path, [stat.ino, stat.mode, stat.ctimeNs, hash].join("/"));
    if (stat.isDirectory()) {
      for (const name of readdirSync(file)) scan(join(path, name));
    }
  }
  for (const name of readdirSync(root)) {
    if (omitHistory && name === ".tenet") continue;
    scan(name);
  }
  return files;
}

export function report(stdout: string) {
  const data: unknown = JSON.parse(stdout);
  if (validate(data) === false) throw new Error(JSON.stringify(validate.errors));
  const { total, ...counts } = data.counts;
  expect(total).toBeGreaterThan(0);
  expect(new Set(data.rows.map((row) => row.id)).size).toBe(total);
  expect(data.rows).toHaveLength(total);
  for (const [state, n] of Object.entries(counts))
    expect(data.rows.filter((r) => r.state === state)).toHaveLength(n);
  expect(data.spend.requests).toBe(0);
  return data;
}

const audit = ["check", "--all", "--json"];

export function missingTools(
  repo: Project,
  file: string,
  source: string,
  clause: string,
  tools: string[],
) {
  repo.write(file, source);
  if (file.endsWith(".ts"))
    repo.write(
      "tsconfig.json",
      '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
    );
  repo.run(0, "sync");
  const production = manifest(repo.cwd);
  const result = report(repo.run(2, ...audit).stdout);
  expect(result.complete).toBe(false);
  expect(result.counts.fail).toBe(0);
  expect(result.rows).toContainEqual(expect.objectContaining({ id: clause, state: "pass" }));
  const gaps = result.rows.filter((row) => row.state === "inconclusive");
  expect(gaps.map((row) => row.id).sort()).toEqual(
    tools.map((t) => clause.split("#")[0] + "#" + t).sort(),
  );
  for (const r of gaps) expect(r.gaps.map((g) => g.reason).join()).toContain("Missing tool");
  expect(manifest(repo.cwd, true)).toEqual(production);
}

export function mixedHistory(repo: Project) {
  const { cwd, run, write } = repo;
  const clause = "typescript@1#explicit-exports";
  const file = "index.ts";
  const source = "export function request(url: string) { return fetch(url); }";
  missingTools(repo, file, source, clause, ["tsc", "oxlint", "oxfmt"]);
  const guide: unknown = JSON.parse(run(0, "status", file, "--json").stdout);
  expect(guide).toMatchObject({ guide: { hypothetical: false, effects: ["network"] } });
  write(file, "const local = 1;\nexport {};\n");
  const production = manifest(cwd, true);
  const { stdout, ms } = run(1, ...audit);
  expect(ms).toBeLessThan(process.env.CI ? 30_000 : 5_000);
  const { run: handle, id, head, findings, rows } = report(stdout);
  expect(rows).toContainEqual(
    expect.objectContaining({ id: "typescript@1#tsc", state: "inconclusive" }),
  );
  const finding = findings.find((f) => f.clauses.includes(clause) && f.location?.path === file);
  if (!finding) throw Error("Missing confirmed export violation");
  const history = join(cwd, ".tenet/v2/runs");
  const sealed = manifest(history);
  expect(readFileSync(join(history, id, "report.json"), "utf8")).toBe(stdout);
  const target = handle + "/" + finding.id;
  const answer = JSON.parse(repo.run(0, "ask", target, "--json").stdout);
  expect(answer).toMatchObject({ run: handle, snapshot: head, target, verdict: 1, exit: 0 });
  expect(manifest(history)).toEqual(sealed);
  const actions = repo.run(1, "check", "--all", "--github");
  expect(actions.stdout).toContain("::error file=index.ts,");
  expect(actions.stdout).toContain("### Tenet R");
  expect(actions.stdout).toContain("GAP");
  expect(actions.stdout).toContain("exit 1");
  expect(actions.stderr).not.toContain("\x1b");

  expect(manifest(cwd, true)).toEqual(production);
  return ms;
}

function recoveredRows(result: CheckReport) {
  return result.rows.map(({ startedMs, settledMs, elapsedMs, ...row }) => {
    if (row.state === "pass") {
      if (!startedMs || !settledMs) throw Error("Missing row timestamps for " + row.id);
      expect(settledMs).toBeGreaterThanOrEqual(startedMs);
      expect(elapsedMs).toBe(Math.max(1, settledMs - startedMs));
      expect(elapsedMs).toBeLessThanOrEqual(result.elapsedMs);
    } else {
      expect(startedMs).toBeUndefined();
      expect(settledMs).toBeUndefined();
      expect(elapsedMs).toBe(0);
    }
    return row;
  });
}

export function recovery({ cwd, run, write }: Project) {
  run(0, "sync");
  write("index.ts", "export const enabled = true;");
  const production = manifest(cwd);
  const first = report(run(0, ...audit).stdout);
  expect(first.complete).toBe(true);
  expect(first.counts.pass + first.counts.unaffected).toBe(first.counts.total);
  const warm = report(run(0, ...audit).stdout);
  expect(warm.counts.unchanged).toBe(first.counts.pass);
  expect(warm.rows.every((row) => row.elapsedMs === 0)).toBe(true);
  rmSync(join(cwd, ".tenet"), { recursive: true });
  const fresh = report(run(0, ...audit).stdout);
  expect(fresh.id).not.toBe(first.id);
  expect(fresh.head).toBe(first.head);
  expect(recoveredRows(fresh)).toEqual(recoveredRows(first));
  expect(fresh.counts.unchanged).toBe(0);
  expect(manifest(cwd, true)).toEqual(production);
}

export async function cancel({ cwd, command, run, write }: Project) {
  run(0, "sync");
  for (let i = 0; i < 64; i++) write(`file${i}.ts`, `export const value = ${i};`);
  const production = manifest(cwd);
  const child = Bun.spawn([...command, "check", "--all", "--json"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 15_000,
  });
  const errors = new Response(child.stderr).text();
  const output = new Response(child.stdout).text();
  try {
    // The SIGINT handler is live by the time check opens its store, before it scans the files.
    const index = join(cwd, ".tenet/v2/index.sqlite");
    while (!existsSync(index) && child.exitCode === null && child.signalCode === null)
      await Bun.sleep(1);
    expect(existsSync(index)).toBe(true);
    child.kill("SIGINT");
    expect(await child.exited, await errors).toBe(130);
    expect(child.signalCode).toBeNull();
    const cancelled = JSON.parse(await output);
    expect([cancelled.exit, ["tenet.error/1", "tenet.check/3"].includes(cancelled.schema)]).toEqual(
      [130, true],
    );
    expect(manifest(cwd, true)).toEqual(production);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    await child.exited;
  }
}
