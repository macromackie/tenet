import { existsSync } from "node:fs";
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
  repo.write(
    ".contracts/decisions.yaml",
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
    const exit = await Effect.runPromise(
      main(
        args,
        "9",
        {
          cwd: () => repo.root,
          out: (s) => out.push(s),
          err: () => {},
        },
        { options },
      ),
    );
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

test("OpenRouter key is required for check and ask", () => {
  for (const [command, env] of [
    ["check", {}],
    ["ask", {}],
    ["check", { OPENAI_API_KEY: "present" }],
    ["check", { ANTHROPIC_API_KEY: "present" }],
  ] as const) {
    expect(Effect.runSyncExit(reviewOptions({ command, env }))._tag).toBe("Failure");
  }
  expect(
    Effect.runSync(reviewOptions({ command: "check", env: { OPENROUTER_API_KEY: "present" } })),
  ).toMatchObject({
    coordinator: { provider: "openrouter", modelId: "openai/gpt-6.1-terra", effort: "medium" },
    fast: { provider: "openrouter", modelId: "openai/gpt-6.1-terra", effort: "low" },
    limits: {
      maxTokens: 20_000_000,
      maxWallMs: 300_000,
      maxUsd: 25,
      maxCalls: 512,
      maxConcurrency: 16,
      maxSpawns: 128,
    },
  });
});

test("OpenRouter model and numeric cap overrides are validated", () => {
  const o = Effect.runSync(
    reviewOptions({
      command: "check",
      env: {
        OPENROUTER_API_KEY: "present",
        TENET_MAX_TOKENS: "125",
        TENET_MAX_USD: "0.10",
        TENET_MAX_WALL_MS: "50",
        TENET_REVIEW_MODEL: "anthropic/claude-sonnet-4-6",
        TENET_COORDINATOR_MODEL: "openai/small",
        TENET_CHALLENGE_MODEL: "openai/big",
      },
    }),
  );
  expect(o).toMatchObject({
    limits: { maxTokens: 125, maxUsd: 0.1, maxWallMs: 50 },
    standard: { provider: "openrouter", modelId: "anthropic/claude-sonnet-4-6" },
    coordinator: { provider: "openrouter", modelId: "openai/small" },
    challenger: { provider: "openrouter", modelId: "openai/big" },
  });
  for (const name of ["TENET_MAX_TOKENS", "TENET_MAX_USD", "TENET_MAX_WALL_MS"] as const) {
    for (const bad of ["0", "-1"]) {
      for (const command of ["check", "ask"] as const) {
        const result = Effect.runSyncExit(
          reviewOptions({
            command,
            env: { OPENROUTER_API_KEY: "present", [name]: bad },
          }),
        );
        expect(result._tag).toBe("Failure");
        if (result._tag === "Failure") {
          expect(String(result.cause)).toContain(
            "Expected a positive limit for " + name + " (Tenet requires live LLM review)",
          );
        }
      }
    }
  }
});

test("effort overrides preserve OpenRouter routes", () => {
  const o = Effect.runSync(
    reviewOptions({
      command: "check",
      env: {
        OPENROUTER_API_KEY: "present",
        TENET_COORDINATOR_MODEL: "openrouter/openai/gpt-6.1-terra:nitro:xhigh",
        TENET_REVIEW_MODEL: "openai/gpt-6.1-terra:off",
        TENET_CHALLENGE_MODEL: "openrouter/openai/gpt-6.1-terra:batch",
      },
    }),
  );
  expect(o.coordinator).toEqual({
    provider: "openrouter",
    modelId: "openai/gpt-6.1-terra:nitro",
    effort: "xhigh",
  });
  expect(o.fast).toEqual({
    provider: "openrouter",
    modelId: "openai/gpt-6.1-terra",
    effort: "off",
  });
  expect(o.standard).toEqual(o.fast);
  expect(o.challenger.modelId).toBe("openai/gpt-6.1-terra:batch");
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
