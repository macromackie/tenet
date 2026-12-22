import { write, commit } from "../fixture.ts";
import { test, expect } from "bun:test";
import { join } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Effect, Schema } from "effect";
import { config } from "../tools/probe.ts";
import { reviewOptions } from "../../src/cli/review.ts";
import { main } from "../../src/cli/program.ts";
import { github } from "../../src/cli/render/github.ts";
import { CheckReport } from "../../src/check/index.ts";
import { fixture, options, script, direct } from "../review/harness.ts";
import { parallel, coordinator, worker, tools, runProbes } from "../review/challenge.ts";
import { type Services } from "../../src/cli/index.ts";

const zeroBudgetOptions = { ...options, limits: { ...options.limits, maxTokens: 0 } };
const checked = Schema.decodeUnknownSync(Schema.fromJsonString(CheckReport));
function command(root: string, services: Services = {}) {
  return async (...args: string[]) => {
    const out: string[] = [];
    const order: string[] = [];
    const io = {
      cwd: () => {
        order.push("cwd");
        return root;
      },
      out: (s: string) => out.push(s),
      err: (s: string) => order.push(s),
    };
    const exit = await Effect.runPromise(main(args, "2", io, services));
    const stderr = order.filter((event) => event !== "cwd").join("");
    expect(out.length, stderr).toBe(1);
    const stdout = out.join("");
    if (args.includes("--json")) expect(stdout.split("\n")).toHaveLength(2);
    return { exit, stdout, stderr, order };
  };
}
test.concurrent("offline placement, history miss, preview and idempotent sync have separate write boundaries", async () => {
  using repo = fixture();
  const run = command(repo.root);
  expect((await run()).exit).toBe(0);
  const status = await run("status", "src/new.ts", "--json");
  expect(JSON.parse(status.stdout)).toMatchObject({
    schema: "tenet.status/3",
    guide: { hypothetical: true },
  });
  expect((await run("ask", "R98", "--json")).exit).toBe(3);
  expect((await run("sync", "--dry-run", "--json")).exit).toBe(1);
  repo.write(
    "tsconfig.json",
    JSON.stringify({ compilerOptions: { strict: true, noUncheckedIndexedAccess: true } }),
  );
  expect((await run("sync", "--dry-run", "--json")).exit).toBe(0);
  expect(existsSync(join(repo.root, "tenet.toml"))).toBeFalse();
  expect(existsSync(join(repo.root, ".tenet"))).toBeFalse();
  expect((await run("sync", "--json")).exit).toBe(0);
  expect(JSON.parse((await run("sync", "--json")).stdout).outcome).toBe("unchanged");
});
test.concurrent("budget gaps group by reason in text and retain every claim in JSON", async () => {
  using repo = fixture("\n## Second {#two}\nKeep records.\n## Third {#three}\nKeep results.");
  const f = script(direct);
  const capped = command(repo.root, { options: zeroBudgetOptions, provider: { stream: f.stream } });
  const gap = await capped("check", "--all");
  expect(gap.order[0]).toContain("discovering");
  expect(gap.exit).toBe(2);
  expect(gap.stdout).toMatch(/^GAP .*3 claims/mu);
  const budgets = /^GAP\s+budget\s+Run ended early \(budget\)/gmu;
  expect(gap.stdout.match(budgets)).toHaveLength(1);
  const report = checked((await capped("check", "--all", "--json")).stdout);
  expect(report.claims).toHaveLength(3);
  expect(report.gaps.some((g) => g.code === "budget")).toBeTrue();
  expect(f.state.callCount).toBe(0);
});
test.concurrent("exhausted budget is a gap, a direct pass exits 0 and fresh bypasses replay", async () => {
  using repo = fixture();
  const f = script(direct);
  const disabled = command(repo.root, {
    options: zeroBudgetOptions,
    provider: { stream: f.stream },
  });
  expect((await disabled("check", "--all")).exit).toBe(2);
  const run = command(repo.root, { options, provider: { stream: f.stream } });
  expect((await run("check", "--all")).exit).toBe(0);
  expect((await run("check", "--all", "--fresh")).exit).toBe(0);
  expect(f.state.callCount).toBe(8);
});
test.concurrent("confirmed red seals exact JSON, replays without generation, and stays addressable by finding after edits", async () => {
  using repo = fixture();
  const f = script(parallel);
  const run = command(repo.root, { options, provider: { stream: f.stream } });
  const red = await run("check", "--all", "--json");
  expect(red.exit).toBe(1);
  expect(red.stderr).toContain("W1 started");
  expect(red.stderr).toContain("B1 completed");
  expect(red.stderr).toContain("settled");
  expect(red.stderr).not.toContain("\x1b");
  const r = checked(red.stdout);
  expect(red.stdout).toBe(
    readFileSync(join(repo.root, ".tenet/v2/runs", r.id, "report.json"), "utf8"),
  );
  const calls = f.state.callCount;
  const replay = await run("check", "--all");
  expect(replay.exit).toBe(1);
  for (const s of ["FAIL", "Evidence", "Ask", "R2/F1", "exit 1"])
    expect(replay.stdout).toContain(s);
  expect(replay.stdout).toContain("mail.ts:1–1");
  expect(replay.stdout).toContain("confirmed by W1, W2");
  repo.write("mail.ts", "export const fixed = 1");
  expect((await run("ask", "R1/F1", "--json")).exit).toBe(0);
  expect(f.state.callCount).toBe(calls);
  const findings = r.findings.map((f) => ({
    ...f,
    observed: "<bad>%\n::warning::",
    location: f.location ? { ...f.location, path: "a,:%.ts" } : null,
  }));
  const output = github({ ...r, findings });
  expect(output.annotations).toContain("file=a%2C%3A%25.ts");
  expect(output.annotations).toContain("%25%0A");
  expect(output.annotations.trim().split("\n")).toHaveLength(1);
  expect(output.summary).toContain("&lt;bad&gt;");
  expect(output.summary).not.toContain("::warning");
  expect(github({ ...r, stale: true }).annotations).toBe("");
}, 20000);
const cancel = "\n## Cancellation {#cancel}\nStop on cancellation.";
function edit(root: string, revision: number) {
  const main = "export const send=" + Number(revision > 0) + ",cancel=" + Number(revision > 1);
  write(root, "mail.ts", main);
  if (revision >= 3) writeFileSync(join(root, "unrelated.ts"), "export const unrelated=1");
  if (revision >= 4)
    write(root, "caller.ts", 'import { send } from "./mail"; export const wrapped=send');
  if (revision >= 5)
    writeFileSync(
      join(root, "adapter.ts"),
      'import { wrapped } from "./caller"; export class First {send(){return wrapped}}',
    );
}
async function outcome(root: string, revision: number) {
  edit(root, revision);
  const f = script((ctx) =>
    tools(ctx).includes("delegate") ? coordinator(ctx) : worker(ctx, "source"),
  );
  const run = command(root, { options, provider: { stream: f.stream } });
  const value = await run("check", "--all", "--json");
  const report = checked(value.stdout);
  const codes = report.findings.map((x) => x.code).sort();
  expect(codes).toEqual(["cancel", "send"].slice(0, Math.max(0, 2 - revision)));
  expect(value.exit).toBe(revision < 2 ? 1 : 0);
  expect(report.complete).toBeTrue();
  return {
    codes,
    head: report.head,
    claims: report.claims.map((c) => [c.clause, c.state === "unchanged" ? "pass" : c.state]),
  };
}
test.concurrent("two independently confirmed defects clear one at a time, cold checks agree and the first finding survives", async () => {
  using warm = fixture(cancel);
  for (let revision = 0; revision < 6; revision++) {
    using cold = fixture(cancel);
    const run = (repo: typeof warm) => outcome(repo.root, revision);
    const [current, fresh] = await Promise.all([run(warm), run(cold)]);
    expect(current).toEqual(fresh);
    if (revision !== 1 && revision !== 5) continue;
    const answer = await command(warm.root, { options })("ask", "R1/F1", "--json");
    expect(answer.exit).toBe(0);
    const a = JSON.parse(answer.stdout);
    expect(a.verdict).toBe(1);
    expect(
      a.citations.some((c: { location?: { path: string } }) => c.location?.path === "mail.ts"),
    ).toBeTrue();
  }
}, 60000);
test.concurrent("stale publication keeps the frozen verdict and withholds obsolete annotations", async () => {
  using repo = fixture();
  let edited = false;
  const f = script((ctx) => {
    if (!edited) {
      repo.write("mail.ts", "export const fixed=1");
      edited = true;
    }
    return parallel(ctx);
  });
  const run = command(repo.root, { options, provider: { stream: f.stream } });
  const red = await run("check", "--all", "--json");
  const report = checked(red.stdout);
  expect(red.exit).toBe(1);
  expect(report.stale).toBeTrue();
  expect(github(report).annotations).toBe("");
  expect(github(report).summary).toContain("Checkout changed");
  expect(JSON.parse((await run("status", "--json")).stdout).fresh).toBeFalse();
});
test.concurrent("placement groups related paths by role and preserves every path in JSON", async () => {
  using repo = fixture();
  const run = command(repo.root);
  const mail = readFileSync(join(repo.root, ".contracts/mail/CONTRACT.md"), "utf8");
  for (const id of ["a", "b", "c", "d"]) {
    write(repo.root, ".contracts/" + id + "/CONTRACT.md", mail.replace("id: mail", "id: " + id));
  }
  write(repo.root, "tenet.toml", config() + '[roles]\ngenerated=["routes.ts"]');
  for (const path of ["client.ts", "routes.ts"])
    writeFileSync(join(repo.root, path), 'import {send} from "./mail"; export const n=send');
  const human = await run("status", "mail.ts");
  const { guide, edits } = JSON.parse((await run("status", "mail.ts", "--json")).stdout);
  expect(guide.footprint).toHaveLength(7);
  expect(guide.clauses).toHaveLength(5);
  for (const id of guide.clauses) expect(human.stdout).toContain(id);
  expect(edits).toContainEqual({ path: "routes.ts", reason: "generated consumer" });
  expect(human.stdout).toContain("client.ts · consumer");
});
test.concurrent("Pi receives Terra medium for coordination and low for both worker investigations", async () => {
  using repo = fixture();
  const provider = script(parallel);
  const calls = new Map<string, string>();
  const run = command(repo.root, {
    options: Effect.runSync(
      reviewOptions({ command: "check", env: { OPENROUTER_API_KEY: "present" } }),
    ),
    provider: {
      stream(model, ctx, opts) {
        const role = tools(ctx).includes("delegate")
          ? "coordinator"
          : tools(ctx).includes("codemode")
            ? "investigate"
            : "verify";
        calls.set(role, model.provider + "/" + model.id + ":" + opts?.reasoning);
        return provider.stream(model, ctx, opts);
      },
    },
  });
  expect((await run("check", "--all")).exit).toBe(1);
  expect(Object.fromEntries(calls)).toEqual({
    coordinator: "openrouter/openai/gpt-6.1-terra:medium",
    investigate: "openrouter/meta/muse-ember-1.1:low",
    verify: "openrouter/meta/muse-ember-1.1:low",
  });
});
function examples(root: string) {
  const files: Record<string, string> = {
    "pkg/.contracts/local/CONTRACT.md":
      '---\nid: local\nkind: function\nowner: app\ngoverns: ["*.ts"]\nexample: {path: index.ts, export: run, shape: function}\n---\n## Run {#run}\nRun once.',
    "pkg/.contracts/unsafe-call/CONTRACT.md":
      '---\nid: unsafe-call\nkind: function\nowner: app\ngoverns: ["**/*.ts"]\nexample: {path: bad.ts, export: run, shape: function}\n---\n## Run {#run}\nRun once.',
    "pkg/index.ts": "export function run() {}",
    "pkg/bad.ts": 'import {read} from "./session"; export function run() {read()}',
    "pkg/session.ts": 'export {read} from "./db";',
    "pkg/db.ts": "export function read() {sql.unsafe(text); obj[key]()}",
    "main.ts":
      'import {run} from "./pkg"; import {run as bad} from "./pkg/bad"; import {send} from "./mail"; if(send){run();bad()}',
    "tenet.toml": config("universal@2"),
    "other.rs": "pub fn other() {}",
    "other.ts": "export function load(name:string) {return import(name)}",
  };
  for (const [path, body] of Object.entries(files)) write(root, path, body);
  commit(root);
  write(root, "pkg/index.ts", "export function run() {return 1}");
  write(root, "pkg/db.ts", "export function read() {sql.unsafe(text); obj[key](); return 1}");
}
test.concurrent("status separates verified examples from transitive hazards", async () => {
  using repo = fixture();
  const { root } = repo;
  examples(root);
  const run = command(root, { options, provider: { stream: script(runProbes).stream } });
  const status = async () => JSON.parse((await run("status", "pkg/NewThing.ts", "--json")).stdout);
  expect((await status()).guide).toMatchObject({
    example: null,
    exampleWithheld: [{ path: "pkg/bad.ts" }],
  });
  async function check(...flags: string[]) {
    const report = checked((await run("check", "--json", ...flags)).stdout);
    return report.rows.find((r) => r.id === "universal@1#canonical-examples");
  }
  const row = await check();
  expect(row?.state).toBe("inconclusive");
  expect(row?.claims).toHaveLength(2);
  const { guide, inventory } = await status();
  expect(inventory.contracts[0].example.visibility.state).toBe("verified");
  expect(guide.example).toBe("pkg/index.ts");
  expect(guide.exampleWithheld).toMatchObject([{ path: "pkg/bad.ts" }]);
  const reasons = guide.exampleWithheld[0].reasons.join();
  expect(reasons).toMatch(/hazard-discovery.*pkg\/db.ts/);
  expect(reasons.match(/dynamic callee/gu)).toHaveLength(1);
  expect((await run("status", "pkg/deeper/new.ts")).stdout).toMatch(/Withheld · pkg\/bad.ts .*db/);
  for (const flags of [[], ["--fresh"]]) {
    expect((await check(...flags))?.claims).toEqual(row?.claims);
    expect((await status()).guide).toEqual(guide);
  }
  write(root, "pkg/index.ts", "export function run() {return 2}");
  const stale = (await status()).guide;
  expect(stale.example).toBeNull();
  expect(stale.exampleWithheld[0].reasons.join()).toMatch(/stale/i);
  write(root, "pkg/db.ts", "export function read() {return 1}");
  expect(await check("--all")).toMatchObject({ state: "pass", claims: row?.claims });
  expect((await status()).guide.exampleWithheld).toEqual([]);
  write(root, "tenet.toml", config("typescript@2"));
  const human = await run("status", "pkg/NewThing.ts");
  expect(human.exit).toBe(0);
  expect(human.stdout).toContain("Invalid · use new-thing.ts · typescript@2#filename-grammar");
}, 45000);
