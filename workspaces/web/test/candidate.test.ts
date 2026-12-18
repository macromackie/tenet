import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { git, verifyTree } from "../src/walkthrough/candidate.ts";
import { contract } from "../content/contracts.ts";
import type { WebBuildError } from "../src/errors.ts";
import {
  examples,
  invocation,
  Candidate,
  adopt,
  report,
  status,
  sync,
  answer,
  errorDocument,
} from "../src/walkthrough/index.ts";
import { verify } from "./fixture.ts";
import { adoption, globalInterface, invalid } from "./surface.ts";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "tenet-tree-"));
  const cwd = join(root, "repo");
  mkdirSync(cwd);
  return {
    root,
    cwd,
    [Symbol.dispose]() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test("fixture commits never launch automatic maintenance", async () => {
  using repo = fixture();
  const trace = join(repo.root, "trace.jsonl");
  const env = {
    HOME: repo.root,
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TRACE2_EVENT: trace,
  };
  const run = (...args: string[]) => Effect.runPromise(git({ cwd: repo.cwd, env }, ...args));
  await run("init", "--quiet", "--template=", "-b", "main");
  await run(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-qm",
    "Fixture",
  );
  const events = readFileSync(trace, "utf8");
  assert.match(events, /"event":"start".*"commit"/u);
  assert.doesNotMatch(events, /"event":"child_start".*"(?:maintenance|gc)".*"--auto"/u);
});

const check = invocation(["check", "--json"], 2, "history");
const ask = invocation(["ask", "R1", "--json"]);

function change(cwd: string, call: typeof check, edit: () => void) {
  return Effect.runPromise(
    verifyTree(
      cwd,
      call,
      3,
      Effect.sync(() => {
        edit();
        return { code: call.expectedExit };
      }),
    ),
  );
}

for (const [path, action] of [
  [".git/objects/maintenance.lock", "removed"],
  ["src/mail.ts", "changed"],
  [".git/index", "changed"],
] as const) {
  test("reports the exact fixture change to " + path, async () => {
    using repo = fixture();
    const file = join(repo.cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "before");
    await assert.rejects(
      change(repo.cwd, check, () => {
        if (action === "removed") rmSync(file);
        else writeFileSync(file, "after");
      }),
      (error: Error) => {
        assert.match(error.message, /tenet check --json \[3\]/u);
        assert(error.message.includes(action + "  " + path));
        assert.match(error.message, /exit\s+2/u);
        return true;
      },
    );
  });
}

test("ask tolerates SQLite churn but still compares other private files", async () => {
  using repo = fixture();
  const db = join(repo.cwd, ".tenet/v2/index.sqlite");
  mkdirSync(dirname(db), { recursive: true });
  await change(repo.cwd, ask, () => {
    for (const suffix of ["", "-shm", "-wal", "-journal"]) writeFileSync(db + suffix, "");
  });
  await assert.rejects(
    change(repo.cwd, ask, () => writeFileSync(db + ".bak", "")),
    /added  \.tenet\/v2\/index\.sqlite\.bak/u,
  );
});

test("a changed symlink target is visible even when both targets are missing", async () => {
  using repo = fixture();
  const path = join(repo.cwd, "link");
  symlinkSync("missing", path);
  await assert.rejects(
    change(repo.cwd, check, () => {
      rmSync(path);
      symlinkSync("elsewhere", path);
    }),
    /changed  link/u,
  );
});

test.concurrent(
  "global help, aliases, options and exit precedence",
  () => verify(globalInterface),
  15000,
);
test.concurrent(
  "reject unknown commands, duplicate options and incompatible outputs",
  () => verify(invalid),
  15000,
);
test.concurrent(
  "sync is repeatable and a blocked adoption leaves configuration intact",
  () => verify(adoption),
  15000,
);

test.concurrent(
  "SIGINT interrupts an active checklist without changing project files",
  () =>
    verify(function* () {
      const p = yield* Candidate;
      yield* adopt();
      for (let i = 0; i < 40; i++)
        yield* p.write("src/a" + i + ".ts", "export function hello(){return true;}");
      const result = yield* p.run(invocation(["check", "--all"], 130, "history"));
      assert.match(result.stdout + result.stderr, /cancelled/i);
    }),
  20000,
);

test.concurrent(
  "status links overlapping policy to production exposure and growth to the changed suite",
  () =>
    verify(function* () {
      const p = yield* Candidate;
      yield* adopt();
      yield* p.write(".contracts/delivery/CONTRACT.md", contract);
      yield* p.write(
        ".contracts/retry/CONTRACT.md",
        contract.replace("mail.delivery", "mail.retry"),
      );
      yield* p.write("src/providers/mail.ts", "export function send() {}");
      yield* p.write("test/mail/send.test.ts", "expect(send()).toBe(true);");
      yield* p.git("add", ".");
      yield* p.git("commit", "-qm", "Add provider");
      const added = "test/mail/retry.test.ts";
      yield* p.write(added, "expect(retry()).toBe(true);\n".repeat(210).trimEnd());
      const data = yield* status((yield* p.run(invocation(["status", "--json"]))).stdout);
      const overlap = data.health.pressure?.identicalScopes[0];
      assert.deepEqual(overlap?.contracts, ["mail.delivery", "mail.retry"]);
      assert.equal(overlap.productionExposure, data.health.pressure?.heaviestFiles?.[0]?.words);
      const suite = data.testTrends?.drilldown?.suites[0];
      assert.equal(suite?.test.added, 210);
      assert.deepEqual(suite.paths, [added]);
      const text = (yield* p.run(invocation(["status"]))).stdout;
      assert(text.includes(added) && text.includes("mail.retry"));
    }),
  15000,
);

test.concurrent(
  "placement only recommends a verified current example",
  () =>
    verify(function* () {
      const p = yield* Candidate;
      yield* adopt();
      const example = "src/providers/terminal.ts";
      const nomination =
        "example: { path: " + example + ", export: renderTerminal, shape: function }";
      yield* p.write(
        ".contracts/delivery/CONTRACT.md",
        contract.replace("owner: mailer", "owner: mailer\n" + nomination),
      );
      const lookup = function* () {
        return yield* status((yield* p.run(examples.placement)).stdout);
      };
      const valid = "export function renderTerminal() { return 1; }";
      yield* p.write(example, valid);
      const checked = yield* report((yield* p.run({ ...examples.audit, expectedExit: 2 })).stdout);
      const current = yield* lookup();
      assert.equal(current.latest, checked.run);
      assert(current.fresh);
      assert.equal(current.guide?.example, example);
      assert.equal(current.guide.policyWeight?.contributors[0]?.contract, "mail.delivery");
      yield* p.write(example, valid.replace("1", "2"));
      const stale = yield* lookup();
      assert(!stale.fresh);
      assert.equal(stale.guide?.example, null);
      for (const source of [
        valid.replace("renderTerminal", "other"),
        'export function renderTerminal() { return fetch("/"); }',
      ]) {
        yield* p.write(example, source);
        const result = yield* report((yield* p.run({ ...examples.audit, expectedExit: 1 })).stdout);
        assert(result.findings.some((f) => f.clauses.includes("universal@1#canonical-examples")));
        assert.equal((yield* lookup()).guide?.example, null);
      }
    }),
  30000,
);
test("reject incomplete or concatenated report documents", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      for (const decode of [sync, status, answer, report, errorDocument]) {
        const malformed: Effect.Effect<unknown, WebBuildError> = decode("{}");
        const bad = yield* Effect.flip(malformed);
        assert.match(bad.message, /^(sync|status|ask|check|error):/);
      }
      const error = '{"schema":"tenet.error/1","message":"invalid","code":"operation","exit":3}';
      yield* Effect.flip(errorDocument(error + "\n" + error));
    }),
  ));
