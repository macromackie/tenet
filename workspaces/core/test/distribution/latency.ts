import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { manifest, report, type Project } from "./isolation.ts";

const sustained = process.env.TENET_BENCHMARK_SUSTAINED === "1";
const release = Boolean(process.env.TENET_RELEASE_RECORD);
const intelMac = process.platform === "darwin" && process.arch === "x64";
const runnerScale = intelMac ? 12 : sustained ? 2 : 5;

function sampling(label: string) {
  if (sustained) return { warmups: 10, count: 100 };
  if (release && label === "--help") return { warmups: 2, count: 15 };
  return { warmups: 1, count: 5 };
}

function measure(label: string, limit: number, sample: () => number) {
  const { warmups, count } = sampling(label);
  for (let i = 0; i < warmups; i++) sample();
  const samples = Array.from({ length: count }, sample);
  const sorted = samples.toSorted((a, b) => a - b);
  const p95 = sorted.at(Math.ceil(count * 0.95) - 1);
  const median = sorted.at(Math.floor(count / 2));
  if (p95 === undefined || median === undefined) throw new Error("Missing timing samples");
  console.info(`Standalone warm ${label} p95: ${p95.toFixed(2)} ms`);
  if (p95 >= limit) console.warn(`${label} exceeded the ${limit} ms target`);
  // Short runs have p95 equal to the maximum. Guard typical speed and time out each launch.
  const guard = {
    statistic: sustained ? "p95" : "median",
    value: sustained ? p95 : median,
    limit: limit * runnerScale,
  };
  expect(guard.value).toBeLessThan(guard.limit);
  return { warmups, samples, p95, target: limit, guard };
}

export function latency({ cwd, run, write }: Project) {
  const path = "src/providers/mail.ts";
  const before = manifest(cwd);
  const help = measure("--help", 50, () => {
    const { stdout, ms } = run(0, "--help");
    expect(stdout).toContain("tenet");
    return ms;
  });
  const status = measure("status", 200, () => {
    const { stdout, ms } = run(0, "status", path, "--json");
    const guide: unknown = JSON.parse(stdout);
    expect(guide).toMatchObject({ mode: "hypothetical", guide: { path } });
    return ms;
  });
  expect(manifest(cwd)).toEqual(before);
  run(0, "sync");
  write("package.json", '{"name":"mailer"}');
  write("src/index.ts", 'export { send } from "./send.ts";');
  write("src/send.ts", "export const send = () => true;");
  const adopted = measure("status (mailer)", 200, () => {
    const { stdout, ms } = run(0, "status", path, "--json");
    const guide: unknown = JSON.parse(stdout);
    expect(guide).toMatchObject({ mode: "hypothetical", guide: { path, owner: "mailer" } });
    return ms;
  });
  return { help, status, adopted, ...rechecks({ cwd, run, write }) };
}

function rechecks({ cwd, run, write }: Pick<Project, "cwd" | "run" | "write">) {
  const check = () => run(0, "check", "--all", "--mechanical", "--json");
  const first = report(check().stdout);
  const identical = measure("identical recheck", 500, () => {
    const { stdout, ms } = check();
    const result = report(stdout);
    expect(result.coverage.reused).toBe(first.coverage.requested);
    expect(result.snapshot).toBe(first.snapshot);
    return ms;
  });
  let revision = 0;
  let warm = first;
  const twoFiles = measure("two-file recheck", 2000, () => {
    revision++;
    write("src/index.ts", `export { send as send${revision} } from "./send.ts";`);
    write("src/send.ts", `export const send = () => ${revision};`);
    const { stdout, ms } = check();
    warm = report(stdout);
    expect(warm.complete).toBe(true);
    return ms;
  });
  rmSync(join(cwd, ".tenet"), { recursive: true });
  const cold = report(check().stdout);
  const outcomes = (result: typeof warm) =>
    result.obligations.map(({ id, outcome }) => [id, outcome]);
  expect(outcomes(warm)).toEqual(outcomes(cold));
  expect(warm.snapshot).toBe(cold.snapshot);
  expect(warm.findings).toEqual(cold.findings);
  return { identical, twoFiles };
}
