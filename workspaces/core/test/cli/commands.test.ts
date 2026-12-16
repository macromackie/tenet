import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "bun:test";
import { Clock, Effect, Schema } from "effect";
import { parse, quickOutput, commands, runProcess } from "../../src/cli/index.ts";
import { reviewOptions } from "../../src/cli/review.ts";
import { main } from "../../src/cli/program.ts";
import { CheckReport } from "../../src/check/index.ts";
import { fixture, options, direct, script } from "../review/harness.ts";

test("only four commands, bare status and offline bootstrap without cwd", async () => {
  expect(commands.map((c) => c.name).sort()).toEqual(["ask", "check", "status", "sync"]);
  const decode = (...args: string[]) => Effect.runSync(parse(args));
  expect(decode()).toEqual(decode("status"));
  expect(decode("status", "src/file.ts", "--json")).toMatchObject({
    path: "src/file.ts",
    format: "json",
  });
  expect(decode("check", "--fresh", "--base", "main", "--all", "--github")).toEqual({
    cmd: "check",
    scope: "all",
    fresh: true,
    base: "main",
    format: "github",
  });
  expect(decode("ask", "R42/F7", "Which lines?", "--json")).toMatchObject({
    target: "R42/F7",
    question: "Which lines?",
  });
  expect(decode("ask", "mail.contract#send")).toMatchObject({
    target: "mail.contract#send",
    question: null,
  });
  expect(decode("sync", "--dry-run")).toMatchObject({ dryRun: true });
  for (const c of commands)
    expect(quickOutput(["help", c.name], "9")).toEqual(quickOutput([c.name, "-h"], "9"));
  for (const arg of ["help", "-h", "--help", "-V", "--version"]) {
    const out: string[] = [];
    expect(
      await runProcess([arg], "9", {
        cwd() {
          throw Error("unexpected cwd");
        },
        out: (s) => out.push(s),
        err: () => {},
      }),
    ).toBe(0);
    expect(out).toHaveLength(1);
  }
});
test("retired options, duplicate flags, partial and ambiguous requests fail before dispatch", async () => {
  const retired = [
    "mechanical",
    "reshape",
    "overlay",
    "head-only",
    "clause",
    "include-excluded",
    "trace",
    "strict",
    "run",
    "no-replay-exit",
    "format",
    "jsonl",
    "sarif",
  ];
  for (const args of [
    ...retired.map((f) => ["check", "--" + f]),
    ["check", "--all", "--all"],
    ["check", "--json"],
    ["check", "--base", ""],
    ["check", "--base"],
    ["check", "--github"],
    ["check", "."],
    ["ask"],
    ["ask", "R0"],
    ["ask", "R1", "x", "y"],
    ["status", "x", "y"],
    ["status", "--strict"],
    ["sync", "x"],
    ["review"],
  ]) {
    const out: string[] = [],
      err: string[] = [];
    let reads = 0;
    const exit = await runProcess([...args, "--json"], "9", {
      cwd: () => {
        reads++;
        return ".";
      },
      out: (s) => out.push(s),
      err: (s) => err.push(s),
    });
    expect([reads, exit, err.length, out.length]).toEqual([0, 3, 0, 1]);
    expect(JSON.parse(out.join(""))).toMatchObject({ schema: "tenet.error/1", exit: 3 });
  }
});
test("status and check reject a stale ceiling approval and point to sync --dry-run", async () => {
  using repo = fixture();
  writeFileSync(
    join(repo.root, ".contracts/decisions.yaml"),
    `decisions: []
ceiling_ratchet:
  id: debt
  owner: team
  authority: mail#send
  from: b3:${"0".repeat(64)}
  seed: "${"1".repeat(40)}"
  rules: ["universal@1#file-ceiling"]
  reason: Preserve existing debt
`,
  );
  async function run(...args: string[]) {
    const out: string[] = [];
    const exit = await runProcess(args, "9", {
      cwd: () => repo.root,
      out: (s) => out.push(s),
      err: () => {},
    });
    expect(out).toHaveLength(1);
    return { exit, stdout: out.join("") };
  }

  for (const cmd of ["status", "check"]) {
    const result = await run(cmd, "--json");
    expect(result.exit).toBe(3);
    expect(JSON.parse(result.stdout)).toMatchObject({
      schema: "tenet.error/1",
      exit: 3,
      message: expect.stringMatching(/mail#send.*Run tenet sync --dry-run/u),
    });
    if (cmd === "status") expect(existsSync(join(repo.root, ".tenet"))).toBeFalse();
  }
  const preview = await run("sync", "--dry-run");
  expect(preview.stdout.split("\n")[0]).toContain("Explicit owner rebind required");
  expect(preview.stdout).toContain(".contracts/decisions.yaml");
});

test("provider defaults detect configured keys and enforce numeric caps", () => {
  expect(Effect.runSync(reviewOptions({})).authorized).toBeFalse();
  expect(Effect.runSync(reviewOptions({ OPENROUTER_API_KEY: "present" }))).toMatchObject({
    authorized: true,
    coordinator: { provider: "openrouter", modelId: "openai/gpt-6.1-terra", effort: "medium" },
    fast: { modelId: "openai/gpt-6.1-terra", effort: "low" },
    limits: {
      maxTokens: 5_000_000,
      maxWallMs: 180_000,
      maxUsd: 5,
      maxCalls: 256,
      maxConcurrency: 8,
      maxSpawns: 64,
    },
  });
  const o = Effect.runSync(
    reviewOptions({
      OPENAI_API_KEY: "present",
      TENET_MAX_TOKENS: "125",
      TENET_MAX_USD: "0.10",
      TENET_MAX_WALL_MS: "50",
      TENET_REVIEW_MODEL: "anthropic/model",
      TENET_COORDINATOR_MODEL: "openai/small",
      TENET_CHALLENGE_MODEL: "openai/big",
    }),
  );
  expect(o).toMatchObject({
    authorized: true,
    limits: { maxTokens: 125, maxUsd: 0.1, maxWallMs: 50 },
    standard: { provider: "anthropic" },
    coordinator: { modelId: "small" },
    challenger: { modelId: "big" },
  });
  expect(Effect.runSyncExit(reviewOptions({ TENET_MAX_TOKENS: "-1" }))._tag).toBe("Failure");
});

test("effort overrides preserve the provider and OpenRouter route", () => {
  const direct = Effect.runSync(reviewOptions({ OPENAI_API_KEY: "present" }));
  const terra = { provider: "openai", modelId: "gpt-6.1-terra", effort: "medium" };
  expect(direct).toMatchObject({
    coordinator: terra,
    standard: terra,
    challenger: terra,
    fast: { ...terra, effort: "low" },
  });
  const o = Effect.runSync(
    reviewOptions({
      OPENROUTER_API_KEY: "present",
      TENET_COORDINATOR_MODEL: "openrouter/openai/gpt-6.1-terra:nitro:xhigh",
      TENET_REVIEW_MODEL: "openai:gpt-6.1-terra:off",
      TENET_CHALLENGE_MODEL: "openrouter/openai/gpt-6.1-terra:batch",
    }),
  );
  expect(o.coordinator).toEqual({
    provider: "openrouter",
    modelId: "openai/gpt-6.1-terra:nitro",
    effort: "xhigh",
  });
  expect(o.fast).toEqual({ ...terra, effort: "off" });
  expect(o.standard).toEqual(o.fast);
  expect(o.challenger.modelId).toBe("openai/gpt-6.1-terra:batch");
});

test("Anthropic defaults use Sonnet and Haiku at supported efforts", () => {
  const o = Effect.runSync(reviewOptions({ ANTHROPIC_API_KEY: "present" }));
  const sonnet = { provider: "anthropic", modelId: "claude-sonnet-4-6", effort: "medium" };
  expect(o).toMatchObject({
    coordinator: sonnet,
    standard: sonnet,
    challenger: sonnet,
    fast: { provider: "anthropic", modelId: "claude-haiku-4-5", effort: "low" },
  });
});

test("discovery consumes the same clock and deadline as executed rows", async () => {
  using repo = fixture();
  const f = script(direct);
  let stdout = "";
  const clock = Effect.runSync(Clock.Clock);
  let discovering = true;
  const currentTimeMillis = Effect.sync(() => Date.now() - (discovering ? 5000 : 0));
  const discoveryClock: Clock.Clock = Object.create(clock, {
    currentTimeMillis: { value: currentTimeMillis },
  });
  const io = {
    cwd() {
      discovering = false;
      return repo.root;
    },
    err: () => {},
    out: (s: string) => {
      stdout = s;
    },
  };
  const limits = { ...options.limits, maxWallMs: 4000 };
  await Effect.runPromise(
    main(["check", "--all", "--json"], "2", io, {
      options: { ...options, limits },
      provider: { stream: f.stream },
    }).pipe(Effect.provideService(Clock.Clock, discoveryClock)),
  );
  const result = Schema.decodeUnknownSync(CheckReport)(JSON.parse(stdout));
  expect(result.elapsedMs).toBeGreaterThanOrEqual(5000);
  expect(result.end).toBe("deadline");
  expect(result.rows[0]?.elapsedMs).toBeGreaterThan(0);
  expect(f.state.callCount).toBe(0);
});
