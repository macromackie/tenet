import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { contract } from "../content/contracts.ts";
import {
  examples,
  invocation,
  mail,
  provider,
  orphan,
  retry,
  corrected,
  sibling,
  Candidate,
  isolated,
  adopt,
  violate,
  complete,
  report,
  status,
  events,
  sync,
} from "../src/walkthrough/index.ts";
import { Effect } from "effect";
import type { WebBuildError } from "../src/errors.ts";
import { site } from "./site.ts";
import { adoption, formatsAndAnswers, globalInterface, invalid } from "./surface.ts";

function* scopes() {
  const p = yield* Candidate;
  yield* adopt();
  function git(...args: string[]) {
    const child = Bun.spawnSync(["git", ...args], { cwd: p.cwd, env: p.env });
    assert.equal(child.exitCode, 0, child.stderr.toString());
  }
  git("init", "--quiet", "--template=");
  git("add", "package.json", "tenet.toml");
  git("-c", "user.name=Mailer", "-c", "user.email=mail@example.invalid", "commit", "-qm", "Adopt");
  yield* violate();
  const base = yield* report(
    (yield* p.run(invocation(["check", "--base", "HEAD", "--json"], 1, "history"))).stdout,
  );
  assert.equal(base.scope, "changed");
  const paths = yield* report(
    (yield* p.run(invocation(["check", mail, orphan, "--json"], 1, "history"))).stdout,
  );
  assert.deepEqual(paths.scope, [mail, orphan]);
  const overlay = JSON.stringify([
    { path: orphan, text: null },
    { path: sibling, text: retry },
    { path: mail, text: corrected },
  ]);
  const args = [
    "check",
    "--all",
    "--base",
    "HEAD",
    "--trace",
    "--mechanical",
    "--overlay",
    overlay,
    "--json",
  ];
  const result = yield* report((yield* p.run(invocation(args, 0, "history"))).stdout);
  assert.equal(result.mode, "mechanical");
  assert.equal(result.scope, "all");
  yield* complete(result);
  yield* headOnly(overlay);
}
function* headOnly(overlay: string) {
  const p = yield* Candidate;
  const migration = [
    "check",
    "--all",
    "--mechanical",
    "--head-only",
    "--json",
    "--overlay",
    overlay,
  ];
  const partial = yield* report((yield* p.run(invocation(migration, 2, "history"))).stdout);
  assert.equal(partial.coverage.unverified, 1);
  assert(partial.schema === "tenet.check/2" && partial.completeness_reason);
  assert(
    partial.obligations.some((row) => row.scope === "comparison" && row.outcome === "unverified"),
  );
}

function verify(run: () => Effect.fn.Return<void, WebBuildError, Candidate>) {
  return Effect.runPromise(isolated(Effect.gen(run)));
}

test(
  "static navigation, reference and excerpts match the standalone walkthrough",
  () => verify(site),
  30000,
);
test("global help, aliases, options and exit precedence", () => verify(globalInterface), 15000);
test(
  "reject unknown commands, duplicate options and incompatible modes",
  () => verify(invalid),
  15000,
);
test(
  "adoption is repeatable and reports conflicts across language packs",
  () => verify(adoption),
  15000,
);
test(
  "live and saved formats and questions preserve sealed evidence",
  () => verify(formatsAndAnswers),
  30000,
);
test(
  "Git base, explicit paths and virtual edits select the intended subjects",
  () => verify(scopes),
  15000,
);

test(
  "a confirmed violation takes precedence over missing semantic evidence",
  () =>
    verify(function* () {
      const p = yield* Candidate;
      yield* adopt();
      yield* p.write(".contracts/delivery/CONTRACT.md", contract);
      yield* p.write(mail, corrected);
      yield* p.write(sibling, retry);
      const gap = yield* report(
        (yield* p.run(invocation(["check", "--json"], 2, "history"))).stdout,
      );
      assert(gap.coverage.unverified > 0);
      assert.equal(gap.coverage.violated, 0);
      assert(
        gap.obligations.some(
          (row) => row.clause === "mail.delivery#retry" && row.outcome === "unverified",
        ),
      );
      yield* p.run(invocation(["ask", gap.run, "--json"], 3));
      yield* p.write(mail, provider);
      yield* p.write(orphan, retry);
      const mixed = yield* report(
        (yield* p.run(invocation(["check", "--json"], 1, "history"))).stdout,
      );
      assert(mixed.coverage.unverified > 0 && mixed.coverage.violated > 0);
      yield* p.write("tenet.toml", "invalid = [");
      yield* p.run(invocation(["check"], 3, "history"));
    }),
  15000,
);

test(
  "SIGINT cancels active verification without changing project files",
  () =>
    verify(function* () {
      const p = yield* Candidate;
      yield* adopt();
      yield* p.write(
        ".contracts/slow/CONTRACT.md",
        `---
id: slow
kind: boundary
owner: mailer
governs: ["src/**"]
checks: { wait: ["sleep", "5"] }
---
# Cancellation

## Wait for the check. {#wait}`,
      );
      for (let i = 0; i < 40; i++)
        yield* p.write("src/a" + i + ".ts", "export function hello(){return true;}");
      const result = yield* p.run(invocation(["check", "--all", "--mechanical"], 130, "history"));
      assert.match(result.stdout, /cancelled/);
    }),
  20000,
);

test(
  "placement needs a safe public function and current mechanical evidence",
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
      const guide = function* () {
        return (yield* status((yield* p.run(invocation(["status", mail, "--json"]))).stdout)).guide;
      };
      const valid = "export function renderTerminal() { return 1; }";
      yield* p.write(example, valid);
      yield* complete(yield* report((yield* p.run(examples.offline)).stdout));
      assert.equal((yield* guide())?.example, example);
      yield* p.write(example, valid.replace("1", "2"));
      assert.equal((yield* guide())?.example, null);
      for (const source of [
        valid.replace("renderTerminal", "other"),
        'export function renderTerminal() { return fetch("/"); }',
      ]) {
        yield* p.write(example, source);
        const result = yield* report(
          (yield* p.run({ ...examples.offline, expectedExit: 1 })).stdout,
        );
        assert(result.findings.some((f) => f.clause === "universal@1#canonical-examples"));
        assert.equal((yield* guide())?.example, null);
      }
    }),
  15000,
);

test("reject malformed sync plans and progress events", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const plan = yield* Effect.flip(
        sync('{"before":null,"after":"","selected":[],"conflicts":[]}'),
      );
      assert.match(plan.message, /^sync:/);
      const event = yield* Effect.flip(
        events('{"schema":"tenet.event/2","type":"progress","run":"R","data":{}}', true),
      );
      assert.match(event.message, /^event:/);
    }),
  ));
