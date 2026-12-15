import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect, Exit, Fiber, Schedule, Schema, Tracer, type Scope } from "effect";
import { captureHead, type Snapshot } from "../src/snapshot/index.ts";
import * as S from "../src/sandbox/index.ts";
import { environment } from "../src/sandbox/env.ts";
import { dependencies, materialize, validateScope } from "../src/sandbox/materialize.ts";
import { runProcess } from "../src/sandbox/process.ts";

const limits: S.Limits = {
  ms: 3000,
  bytes: 4096,
  memory: 512 * 1024 ** 2,
  processes: 32,
  scratch: 1024 ** 2,
};
let root: string;
let head: Snapshot;
let files: S.Command["files"];

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

beforeEach(() =>
  Effect.runPromise(
    Effect.gen(function* () {
      root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-host-")));
      fs.writeFileSync(join(root, "source"), "original");
      fs.writeFileSync(join(root, "private"), "out of scope");
      fs.symlinkSync("source", join(root, "alias"));
      head = yield* captureHead(root);
      files = [];
      for (const path of ["source", "alias"]) {
        const entry = yield* head.file.evaluate({ get: () => Effect.die("Unexpected read") }, path);
        if (!entry) return yield* Effect.die("Missing fixture");
        files = [...files, { path, entry }];
      }
    }),
  ),
);

afterEach(() => fs.rmSync(root, { force: true, recursive: true }));

function command(script: string, ...args: string[]): S.Command {
  return { argv: ["/bin/sh", "-c", script, "check", ...args], cwd: ".", files, limits };
}

function recorder(spans: Map<string, Tracer.Span>) {
  return Tracer.make({
    span(options) {
      const span = Tracer.nativeTracer.span(options);
      spans.set(span.name, span);
      return span;
    },
  });
}

function unavailable(error: S.SandboxUnavailableError) {
  expect(error.message).toMatch(
    /not permitted|EPERM|missing \/usr\/bin|namespace|permission denied/i,
  );
  return Effect.succeed(null);
}

const isolated = Effect.fnUntraced(function* (cmd: S.Command) {
  const service = yield* S.SandboxService;
  const prepared = yield* service
    .prepare(head, cmd)
    .pipe(Effect.catchTag("SandboxUnavailableError", unavailable));
  if (!prepared) return null;
  expect(Schema.is(S.Identity)(prepared.identity)).toBe(true);
  return yield* prepared.run().pipe(Effect.catchTag("SandboxUnavailableError", unavailable));
});

function expectProbe(spans: Map<string, Tracer.Span>, ready: boolean) {
  const probe = spans.get("tenet.sandbox.probe")?.attributes;
  expect(probe?.get("backend")).toBe(process.platform === "darwin" ? "seatbelt" : "bubblewrap");
  expect(probe?.get("isolation")).toBe(ready ? "isolated" : "unavailable");
  expect(probe?.get("timed_out")).toBe(false);
  expect(probe?.get("duration_ms")).toBeNumber();
  expect(spans.get("tenet.sandbox.materialize")?.attributes.get("isolation")).toBe("staging");
}

check("isolation denies host writes or fails closed and records the probe", function* () {
  const host = join(root, "source");
  const target = join(root, "deps");
  fs.mkdirSync(target);
  fs.writeFileSync(join(target, "entry"), "dependency");
  const cmd = {
    ...command(
      'printf local > source; cat source node_modules/entry && pwd; printf escaped > "$1"; printf escaped > node_modules/entry',
      host,
    ),
    projectRoot: root,
    readOnlyLinks: [{ path: "node_modules", target }],
  };
  const spans = new Map<string, Tracer.Span>();
  const result = yield* isolated(cmd).pipe(
    Effect.provide(S.SandboxLive),
    Effect.withTracer(recorder(spans)),
  );
  if (result) {
    expect(result.code).not.toBe(0);
    expect(result.stdout).toStartWith("originaldependency/");
    expect(fs.existsSync(result.stdout.slice("originaldependency".length).trim())).toBe(false);
    expect(spans.get("tenet.sandbox.execute")?.attributes.get("exit_code")).toBe(result.code);
  }
  expect(fs.readFileSync(host, "utf8")).toBe("original");
  expect(fs.readFileSync(join(target, "entry"), "utf8")).toBe("dependency");
  expectProbe(spans, result !== null);
});

check("an unreadable or non-executable tool cannot pass the isolation probe", function* () {
  const tool = join(root, "source");
  const spans = new Map<string, Tracer.Span>();
  const ready = yield* S.prepare(head, { ...command(""), argv: [tool] });
  const error = yield* ready.run().pipe(Effect.withTracer(recorder(spans)), Effect.flip);
  expect(error).toBeInstanceOf(S.LaunchFailedError);
  expectProbe(spans, false);
  expect(spans.has("tenet.sandbox.execute")).toBe(false);
});

check("malformed commands, scope, limits and missing tools fail before execution", function* () {
  const cmd = command("exit 0");
  const cases: S.Command[] = [
    { ...cmd, cwd: "../host" },
    { ...cmd, readOnlyLinks: [{ path: "deps", target: root }] },
    { ...cmd, files: [...files, ...files] },
    { ...cmd, files: files.map((item) => ({ ...item, path: "private" })) },
    { ...cmd, limits: { ...limits, ms: -1 } },
    { ...cmd, limits: { ...limits, ms: 2 ** 31 } },
    { ...cmd, limits: { ...limits, processes: 0 } },
    { ...cmd, argv: [""] },
    { ...cmd, argv: ["echo", "a\0b"] },
  ];
  for (const input of cases) {
    expect(yield* Effect.flip(S.prepare(head, input))).toBeInstanceOf(S.SandboxInvalidError);
  }
  const missing = yield* Effect.flip(
    S.prepare(head, { ...cmd, argv: ["tenet-nonexistent-test-tool"] }),
  );
  expect(missing).toBeInstanceOf(S.MissingToolError);
  expect(missing.message).toMatch(/missing tool/i);
  expect(
    Schema.is(S.Result)({ end: "exit", code: null, stdout: "", stderr: "", truncated: false }),
  ).toBe(false);
  expect(Schema.is(S.Identity)("abc")).toBe(false);
});

function fixture(cmd: S.Command, started?: (path: string) => void) {
  let path = "";
  return Effect.scoped(
    Effect.gen(function* () {
      const verified = yield* dependencies(head, yield* validateScope(head, cmd));
      const view = yield* materialize(head, verified);
      path = view.root;
      started?.(path);
      const env = environment(view.scratch, cmd.argv[0]);
      return yield* runProcess({ argv: cmd.argv, env, cwd: view.cwd }, cmd.limits);
    }),
  ).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        expect(path).not.toBe("");
        expect(fs.existsSync(path)).toBe(false);
      }),
    ),
  );
}

check("only frozen scoped files and an explicit environment reach the view", function* () {
  fs.writeFileSync(join(root, "source"), "new host value");
  const keys = ["OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"];
  for (const key of keys) {
    const value = process.env[key];
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        process.env[key] = "fixture-secret";
      }),
      () =>
        Effect.sync(() => {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }),
    );
  }
  const result = yield* fixture(
    command("test ! -e private && cat alias && echo local > source && env >&2"),
  );
  expect(result.code).toBe(0);
  expect(result.stdout).toBe("original");
  for (const key of keys) expect(result.stderr).not.toContain(key);
  expect(fs.readFileSync(join(root, "source"), "utf8")).toBe("new host value");
  const partial = { ...command(""), files: files.filter(({ path }) => path === "alias") };
  expect(yield* Effect.flip(S.prepare(head, partial))).toBeInstanceOf(S.SandboxInvalidError);
  expect(yield* Effect.flip(Effect.scoped(materialize(head, partial)))).toBeInstanceOf(
    S.SandboxMaterializeError,
  );
});

check("cleanup reclaims directories even if a tool revoked access", function* () {
  const result = yield* fixture(command("mkdir locked && touch locked/file && chmod 000 locked"));
  expect(result.code).toBe(0);
});

check("nonzero exit preserves separate bounded diagnostics and drains excess output", function* () {
  const cmd = command("printf abcdef; printf 123456 >&2; head -c 200000 /dev/zero; exit 7");
  const result = yield* fixture({ ...cmd, limits: { ...limits, bytes: 4 } });
  expect(result).toEqual({ end: "exit", code: 7, stdout: "abcd", stderr: "1234", truncated: true });
});

check("a launch error releases the view", function* () {
  const failed = yield* Effect.flip(
    fixture({ ...command(""), argv: ["/tenet-missing-executable"] }),
  );
  expect(failed).toBeInstanceOf(S.SandboxExecError);
});

const descendants = `
  echo $$
  /bin/sh -c 'trap "" TERM; echo $$; sleep 30 & echo $!; touch "$TMPDIR/ready"; wait' &
  wait
`;

function expectGone(stdout: string, count = 3) {
  const pids = stdout.trim().split("\n").map(Number);
  expect(pids).toHaveLength(count);
  for (const pid of pids) {
    expect(pid).toBeGreaterThan(1);
    expect(() => process.kill(pid, 0)).toThrow(/ESRCH|No such process/i);
  }
}

check("timeout kills descendants ignoring SIGTERM before returning diagnostics", function* () {
  const cmd = { ...command(descendants), limits: { ...limits, ms: 350 } };
  const error = yield* Effect.flip(fixture(cmd));
  expect(error).toBeInstanceOf(S.SandboxTimeoutError);
  if (error instanceof S.SandboxTimeoutError) expectGone(error.stdout);
});

check("interrupting a running fiber drains its group and removes its view", function* () {
  let path = "";
  const cmd = command('exec > "$TMPDIR/pids"\n' + descendants);
  const fiber = yield* Effect.forkScoped(
    fixture(cmd, (dir) => {
      path = dir;
    }),
  );
  yield* Effect.suspend(() =>
    path && fs.existsSync(join(path, "scratch/ready")) ? Effect.void : Effect.fail("not ready"),
  ).pipe(Effect.retry({ schedule: Schedule.spaced(10), times: 200 }));
  const pids = fs.readFileSync(join(path, "scratch/pids"), "utf8");
  yield* Fiber.interrupt(fiber);
  expect(Exit.hasInterrupts(yield* Fiber.await(fiber))).toBe(true);
  expect(fs.existsSync(path)).toBe(false);
  expectGone(pids);
});

check("an exiting parent cannot leave an open pipe or a background job", function* () {
  const result = yield* fixture(command("sleep 30 & echo $!; exit 1"));
  expect(result.code).toBe(1);
  expectGone(result.stdout, 1);
});

test(
  "pinned Node entry points resolve locally and run only in isolation",
  () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const projectRoot = resolve(import.meta.dir, "../../..");
        const service = yield* S.SandboxService;
        const view = head;
        for (const name of ["oxfmt", "oxlint", "tsc"]) {
          const cmd: S.Command = {
            argv: [name, "--version"],
            cwd: "workspaces/core",
            projectRoot,
            files: [],
            limits,
          };
          const ready = yield* service
            .prepare(view, cmd)
            .pipe(Effect.catchTag("SandboxUnavailableError", unavailable));
          if (!ready) return;
          const result = yield* ready.run();
          expect(result.code, result.stderr).toBe(0);
          expect(result.stdout).toMatch(/\d+\.\d+\.\d+/u);
        }
      }).pipe(Effect.provide(S.SandboxLive)),
    ),
  30000,
);
