import { test, expect } from "bun:test";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Effect, Schema } from "effect";
import { reviewOptions } from "../../src/cli/review.ts";
import { main } from "../../src/cli/program.ts";
import { github } from "../../src/cli/render/github.ts";
import { CheckReport } from "../../src/check/index.ts";
import { fixture, options, script, direct } from "../review/harness.ts";
import { parallel, coordinator, worker, tools } from "../review/challenge.ts";
import type { Services } from "../../src/cli/index.ts";

function command(root: string, services: Services = {}) {
  return async (...args: string[]) => {
    const out: string[] = [],
      err: string[] = [],
      order: string[] = [];
    const exit = await Effect.runPromise(
      main(
        args,
        "2",
        {
          cwd: () => {
            order.push("cwd");
            return root;
          },
          out: (s) => out.push(s),
          err: (s) => {
            order.push(s);
            err.push(s);
          },
        },
        services,
      ),
    );
    expect(out.length, err.join("")).toBe(1);
    const stdout = out.join("");
    if (args.includes("--json")) expect(stdout.split("\n")).toHaveLength(2);
    return { exit, stdout, stderr: err.join(""), order };
  };
}
test("offline placement, history miss, preview and idempotent sync have separate write boundaries", async () => {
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
  writeFileSync(
    join(repo.root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noUncheckedIndexedAccess: true } }),
  );
  expect((await run("sync", "--dry-run", "--json")).exit).toBe(0);
  expect(existsSync(join(repo.root, "tenet.toml"))).toBeFalse();
  expect(existsSync(join(repo.root, ".tenet"))).toBeFalse();
  expect((await run("sync", "--json")).exit).toBe(0);
  expect(JSON.parse((await run("sync", "--json")).stdout).outcome).toBe("unchanged");
});
test("offline gaps group by reason in text and retain every claim in JSON", async () => {
  using repo = fixture("\n## Second {#two}\nKeep records.\n## Third {#three}\nKeep results.");
  const f = script(direct);
  const offline = command(repo.root, {
    options: { ...options, authorized: false },
    provider: { stream: f.stream },
  });
  const gap = await offline("check", "--all");
  expect(gap.order[0]).toContain("discovering");
  expect(gap.exit).toBe(2);
  expect(
    gap.stdout.match(/^GAP .*No provider API key configured .*OPENROUTER_API_KEY/gmu),
  ).toHaveLength(1);
  const json = await offline("check", "--all", "--json");
  const report = Schema.decodeUnknownSync(CheckReport)(JSON.parse(json.stdout));
  expect(report.claims).toHaveLength(3);
  expect(report.gaps.map((g) => g.claim).sort()).toEqual(report.claims.map((c) => c.id).sort());
  expect(f.state.callCount).toBe(0);
});
test("unconfigured coverage is a gap, a direct pass exits 0 and fresh bypasses replay", async () => {
  using repo = fixture();
  const f = script(direct);
  const disabled = command(repo.root, {
    options: { ...options, authorized: false },
    provider: { stream: f.stream },
  });

  expect((await disabled("check", "--all")).exit).toBe(2);
  const run = command(repo.root, { options, provider: { stream: f.stream } });
  expect((await run("check", "--all")).exit).toBe(0);
  expect((await run("check", "--all", "--fresh")).exit).toBe(0);
  expect(f.state.callCount).toBe(8);
});
test("confirmed red seals exact JSON, replays without generation, and stays addressable by finding after edits", async () => {
  using repo = fixture();
  const f = script(parallel);
  const run = command(repo.root, { options, provider: { stream: f.stream } });
  const red = await run("check", "--all", "--json");
  expect(red.exit).toBe(1);
  expect(red.stderr).toContain("W1 started");
  expect(red.stderr).toContain("B1 completed");
  expect(red.stderr).toContain("settled");
  expect(red.stderr).not.toContain("\x1b");
  const r = Schema.decodeUnknownSync(CheckReport)(JSON.parse(red.stdout));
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
  writeFileSync(join(repo.root, "mail.ts"), "export const fixed = 1");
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
  writeFileSync(join(root, "mail.ts"), main);
  if (revision >= 3) writeFileSync(join(root, "unrelated.ts"), "export const unrelated=1");
  if (revision >= 4)
    writeFileSync(
      join(root, "caller.ts"),
      'import { send } from "./mail"; export const wrapped=send',
    );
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
  const report = Schema.decodeUnknownSync(CheckReport)(JSON.parse(value.stdout));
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
test("two independently confirmed defects clear one at a time, cold checks agree and the first finding survives", async () => {
  using warm = fixture(cancel);
  for (let revision = 0; revision < 6; revision++) {
    using cold = fixture(cancel);
    const current = await outcome(warm.root, revision);
    expect(current).toEqual(await outcome(cold.root, revision));
    if (revision !== 1 && revision !== 5) continue;
    const offline = await command(warm.root)("ask", "R1/F1", "--json");
    expect(offline.exit).toBe(0);
    const a = JSON.parse(offline.stdout);
    expect(a.verdict).toBe(1);
    expect(
      a.citations.some((c: { location?: { path: string } }) => c.location?.path === "mail.ts"),
    ).toBeTrue();
  }
}, 60000);

test("stale publication keeps the frozen verdict and withholds obsolete annotations", async () => {
  using repo = fixture();
  let edited = false;
  const f = script((ctx) => {
    if (!edited) {
      writeFileSync(join(repo.root, "mail.ts"), "export const fixed=1");
      edited = true;
    }
    return parallel(ctx);
  });
  const run = command(repo.root, { options, provider: { stream: f.stream } });
  const red = await run("check", "--all", "--json");
  const report = Schema.decodeUnknownSync(CheckReport)(JSON.parse(red.stdout));
  expect(red.exit).toBe(1);
  expect(report.stale).toBeTrue();
  expect(github(report).annotations).toBe("");
  expect(github(report).summary).toContain("Checkout changed");
  expect(JSON.parse((await run("status", "--json")).stdout).fresh).toBeFalse();
});

test("placement groups related paths by role and preserves every path in JSON", async () => {
  using repo = fixture();
  const run = command(repo.root);
  const mail = readFileSync(join(repo.root, ".contracts/mail/CONTRACT.md"), "utf8");
  for (const id of ["a", "b", "c", "d"]) {
    const dir = join(repo.root, ".contracts", id);
    mkdirSync(dir);
    writeFileSync(join(dir, "CONTRACT.md"), mail.replace("id: mail", "id: " + id));
  }
  writeFileSync(
    join(repo.root, "tenet.toml"),
    'version=1\n[pack]\nuse=[]\n[policy]\nprofile="strict"\n[roles]\ngenerated=["routes.ts"]',
  );
  for (const path of ["client.ts", "routes.ts"])
    writeFileSync(join(repo.root, path), 'import {send} from "./mail"; export const n=send');
  const human = await run("status", "mail.ts");
  expect(human.stdout).toContain("Local contracts\n  a\n  b\n  c\n  d\n  mail");
  expect(human.stdout).toContain("Valid · guidance");
  expect(human.stdout).toContain("Consumers and manifests (1)  client.ts");
  expect(human.stdout).toContain("Generated files (1)  routes.ts");
  const json = await run("status", "mail.ts", "--json");
  expect(JSON.parse(json.stdout).guide.footprint).toHaveLength(7);
  expect(JSON.parse(json.stdout).guide.clauses).toHaveLength(5);
});

test("Pi receives Terra medium for coordination and challenges, low for fast reviewers", async () => {
  using repo = fixture();
  const provider = script(parallel);
  const calls = new Map<string, string>();
  const run = command(repo.root, {
    options: Effect.runSync(reviewOptions({ OPENROUTER_API_KEY: "present" })),
    provider: {
      stream(model, ctx, opts) {
        const role = tools(ctx).includes("delegate")
          ? "coordinator"
          : JSON.stringify(ctx).includes("Independently investigate")
            ? "challenger"
            : "reviewer";
        calls.set(role, model.provider + "/" + model.id + ":" + opts?.reasoning);
        return provider.stream(model, ctx, opts);
      },
    },
  });
  expect((await run("check", "--all")).exit).toBe(1);
  expect(Object.fromEntries(calls)).toEqual({
    coordinator: "openrouter/openai/gpt-6.1-terra:medium",
    reviewer: "openrouter/openai/gpt-6.1-terra:low",
    challenger: "openrouter/openai/gpt-6.1-terra:medium",
  });
});

test("status endorses only current canonical subjects in nested workspaces", async () => {
  using repo = fixture();
  const run = command(repo.root, { options: { ...options, authorized: false } });
  const project = join(repo.root, "pkg");
  mkdirSync(join(project, ".contracts", "local"), { recursive: true });
  writeFileSync(
    join(project, ".contracts/local/CONTRACT.md"),
    [
      "---",
      "id: local",
      "kind: function",
      "owner: app",
      'governs: ["*.ts"]',
      "example: {path: index.ts, export: run, shape: function}",
      "---",
      "## Run {#run}",
      "Run once.",
    ].join("\n"),
  );
  writeFileSync(join(project, "index.ts"), "export function run() {}");
  writeFileSync(
    join(repo.root, "main.ts"),
    'import {run} from "./pkg"; import {send} from "./mail"; if(send)run();',
  );
  writeFileSync(
    join(repo.root, "tenet.toml"),
    'version=1\n[pack]\nuse=["universal@2"]\n[policy]\nprofile="strict"',
  );
  const status = async () => JSON.parse((await run("status", "pkg/NewThing.ts", "--json")).stdout);
  expect((await status()).guide.example).toBeNull();
  const result = await run("check", "--all", "--json");
  const report = Schema.decodeUnknownSync(CheckReport)(JSON.parse(result.stdout));
  expect(report.rows.find((r) => r.id === "universal@1#canonical-examples")?.state).toBe("pass");
  expect((await status()).guide.example).toBe("pkg/index.ts");
  writeFileSync(join(project, "index.ts"), "export function run() {return 1}");
  expect((await status()).guide.example).toBeNull();
  writeFileSync(
    join(repo.root, "tenet.toml"),
    'version=1\n[pack]\nuse=["typescript@2"]\n[policy]\nprofile="strict"',
  );
  const human = await run("status", "pkg/NewThing.ts");
  expect(human.exit).toBe(0);
  expect(human.stdout).toContain("Invalid · use new-thing.ts · typescript@2#filename-grammar");
});
