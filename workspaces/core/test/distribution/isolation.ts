import { expect } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  copyFileSync,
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
import type { CheckReport } from "../../src/evidence/index.ts";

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

export function install(root: string) {
  checkAncestors(root);
  const executable = join(root, "tenet");
  copyFileSync(binary, executable);
  for (const name of ["home", "tmp", "empty"]) mkdirSync(join(root, name));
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
  const system = ["/lib", "/lib64", "/usr/lib", "/usr/bin/env", "/etc/ld.so.cache"];
  return [
    "/usr/bin/bwrap",
    "--unshare-all",
    "--die-with-parent",
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    ...system.filter(existsSync).flatMap((path) => ["--ro-bind", path, path]),
    "--bind",
    root,
    root,
    "--chdir",
    cwd,
    "--",
  ];
}

export function project(executable: string, launch: "isolated" | "direct" = "isolated") {
  const root = dirname(executable);
  const cwd = mkdtempSync(join(root, "repo-"));
  checkAncestors(cwd);
  const sandboxed = launch === "isolated" && process.env.TENET_RELEASE_SANDBOX === "1";
  const command = [
    ...(sandboxed ? sandbox(root, cwd) : []),
    "/usr/bin/env",
    "-i",
    "HOME=" + join(root, "home"),
    "TMPDIR=" + join(root, "tmp"),
    "PATH=" + join(root, "empty"),
    "LANG=C",
    "TZ=UTC",
    executable,
  ];
  function run(expected: Exit, ...args: string[]) {
    const argv = [...command, ...args];
    const start = performance.now();
    const child = Bun.spawnSync(argv, { cwd, timeout: 15_000 });
    const ms = performance.now() - start;
    const stderr = child.stderr.toString();
    expect(child.exitCode, args.join(" ") + "\n" + stderr).toBe(expected);
    return { stdout: child.stdout.toString(), stderr, ms };
  }
  function write(path: string, contents: string) {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
  }
  return { cwd, command, run, write };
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
  const { applicable, requested, excluded, holds, violated, unverified } = data.coverage;
  expect(requested).toBeGreaterThan(0);
  expect(new Set(data.obligations.map((row) => row.id)).size).toBe(applicable);
  expect(data.obligations).toHaveLength(applicable);
  expect(requested + excluded).toBe(applicable);
  expect(holds + violated + unverified).toBe(requested);
  const outcomes: CheckReport["obligations"][number]["outcome"][] = [
    "holds",
    "violated",
    "unverified",
    "excluded",
  ];
  for (const outcome of outcomes) {
    expect(data.obligations.filter((row) => row.outcome === outcome)).toHaveLength(
      data.coverage[outcome],
    );
  }
  expect(data.cost_usd).toBe(0);
  return data;
}

const mechanical = ["check", "--all", "--mechanical", "--json"];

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
  const result = report(repo.run(2, ...mechanical).stdout);
  expect(result.complete).toBe(false);
  expect(result.coverage.violated).toBe(0);
  expect(result.obligations).toContainEqual(
    expect.objectContaining({ clause, subject: file, outcome: "holds" }),
  );
  const gaps = result.obligations.filter((row) => row.outcome === "unverified");
  expect(gaps.map((row) => row.clause).sort()).toEqual(
    tools.map((tool) => clause.split("#")[0] + "#" + tool).sort(),
  );
  for (const gap of gaps) expect(gap.reason).toContain("Missing tool");
  expect(manifest(repo.cwd, true)).toEqual(production);
}

export function mixedHistory(repo: Project) {
  const { cwd, run, write } = repo;
  const clause = "typescript@1#explicit-exports";
  const file = "index.ts";
  const source = "export function request(url: string) { return fetch(url); }";
  missingTools(repo, file, source, clause, ["tsc", "oxlint", "oxfmt"]);
  const guide: unknown = JSON.parse(run(0, "status", file, "--json").stdout);
  expect(guide).toMatchObject({ mode: "guide", guide: { effects: ["network"] } });
  write(file, "const local = 1;\nexport {};\n");
  const production = manifest(cwd, true);
  const { stdout, ms } = run(1, ...mechanical);
  expect(ms).toBeLessThan(5000);
  const { run: id, snapshot, findings, obligations } = report(stdout);
  expect(obligations).toContainEqual(
    expect.objectContaining({
      clause: "typescript@1#tsc",
      outcome: "unverified",
      reason: expect.stringContaining("Missing tool"),
    }),
  );
  const finding = findings.find((item) => item.clause === clause && item.path === file);
  if (finding === undefined) throw new Error("Missing confirmed export violation");
  const history = join(cwd, ".tenet/runs");
  const sealed = manifest(history);
  expect(readFileSync(join(history, id, "report.json"), "utf8")).toBe(stdout.trimEnd());
  expect(run(1, "status", "--run", id, "--json").stdout).toBe(stdout);
  const answer: unknown = JSON.parse(run(0, "ask", finding.ask, "--json").stdout);
  expect(answer).toMatchObject({ original: { run: id, snapshot, clause, finding: finding.id } });
  expect(manifest(history)).toEqual(sealed);
  expect(manifest(cwd, true)).toEqual(production);
  return ms;
}

export function recovery({ cwd, run, write }: Project) {
  run(0, "sync");
  write("index.ts", "export const enabled = true;");
  const production = manifest(cwd);
  const first = report(run(0, ...mechanical).stdout);
  expect(first.complete).toBe(true);
  expect(first.coverage.holds).toBe(first.coverage.requested);
  const warm = report(run(0, ...mechanical).stdout);
  expect(warm.coverage.reused).toBe(first.coverage.requested);
  rmSync(join(cwd, ".tenet"), { recursive: true });
  const fresh = report(run(0, ...mechanical).stdout);
  expect(fresh.run).not.toBe(first.run);
  expect(fresh.snapshot).toBe(first.snapshot);
  expect(fresh.obligations).toEqual(first.obligations);
  expect(fresh.coverage.reused).toBe(0);
  expect(manifest(cwd, true)).toEqual(production);
}

export async function cancel({ cwd, command, run, write }: Project) {
  run(0, "sync");
  for (let i = 0; i < 64; i++) write(`file${i}.ts`, `export const value = ${i};`);
  const production = manifest(cwd);
  const child = Bun.spawn([...command, "check", "--all", "--mechanical", "--json"], {
    cwd,
    stdout: "ignore",
    stderr: "pipe",
    timeout: 15_000,
  });
  const errors = new Response(child.stderr).text();
  try {
    // The SIGINT handler is live by the time check opens its store, before it scans the files.
    const index = join(cwd, ".tenet/index.sqlite");
    while (existsSync(index) === false && child.exitCode === null && child.signalCode === null) {
      await Bun.sleep(1);
    }
    expect(existsSync(index)).toBe(true);
    child.kill("SIGINT");
    expect(await child.exited, await errors).toBe(130);
    expect(child.signalCode).toBeNull();
    expect(manifest(cwd, true)).toEqual(production);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    await child.exited;
  }
}
