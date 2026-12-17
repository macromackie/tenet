import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { git, verifyTree } from "../src/walkthrough/candidate.ts";
import { invocation } from "../src/walkthrough/examples.ts";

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
