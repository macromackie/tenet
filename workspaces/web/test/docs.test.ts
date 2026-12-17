import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { Effect } from "effect";
import { contract } from "../content/contracts.ts";
import {
  examples,
  invocation,
  Candidate,
  adopt,
  answer,
  report,
  status,
  sync,
  errorDocument,
} from "../src/walkthrough/index.ts";
import type { WebBuildError } from "../src/errors.ts";
import { verify } from "./fixture.ts";
import { site } from "./site.ts";
import { adoption, globalInterface, invalid } from "./surface.ts";

test(
  "navigation, reference and excerpts match the standalone walkthrough",
  () => verify(site),
  30000,
);
test("global help, aliases, options and exit precedence", () => verify(globalInterface), 15000);
test(
  "reject unknown commands, duplicate options and incompatible outputs",
  () => verify(invalid),
  15000,
);
test(
  "sync is repeatable and a blocked adoption leaves configuration intact",
  () => verify(adoption),
  15000,
);

test(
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

test(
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

test(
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
