import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { contract } from "../content/contracts.ts";
import {
  examples,
  invocation,
  mail,
  corrected,
  orphan,
  sibling,
  retry,
  Candidate,
  adopt,
  answer,
  report,
} from "../src/walkthrough/index.ts";
import { verify } from "./fixture.ts";
import { formatsAndAnswers } from "./surface.ts";

function* scopes() {
  const p = yield* Candidate;
  yield* adopt();
  const base = yield* p.git("rev-parse", "HEAD");
  yield* p.git("update-ref", "refs/remotes/origin/main", base);
  yield* p.write(mail, corrected);
  yield* p.write(sibling, retry);
  yield* p.git("add", mail, sibling);
  yield* p.git("commit", "-qm", "Add provider");
  const head = yield* p.git("rev-parse", "HEAD");
  const changed = invocation(["check", "--json"], 0, "history");
  const clean = yield* report((yield* p.run(changed)).stdout);
  assert.equal(clean.scope, "changed");
  assert.equal(clean.baseSha, head);
  assert(clean.advisories.some((line) => line.includes("No changes against HEAD")));
  const pr = yield* report((yield* p.run(examples.pullRequest)).stdout);
  assert.equal(pr.scope, "changed");
  assert.equal(pr.baseSha, base);
  assert.equal(pr.headSha, head);
  assert(pr.counts.pass > 0);
  const audit = yield* report((yield* p.run(examples.audit)).stdout);
  assert.equal(audit.scope, "all");
  assert(audit.complete && audit.counts.pass > 0);
  yield* p.write(mail, corrected + "\nexport const ready = true;");
  const first = yield* report((yield* p.run(changed)).stdout);
  const repeated = yield* report((yield* p.run(changed)).stdout);
  assert.equal(repeated.replayedFrom, first.run);
  assert(repeated.counts.unchanged > 0);
  const fresh = yield* report((yield* p.run(examples.fresh)).stdout);
  assert.equal(fresh.head, first.head);
  assert.equal(fresh.replayedFrom, null);
  assert.equal(fresh.counts.unchanged, 0);
  assert.equal(fresh.probes.hits, 0);
  assert(fresh.probes.launches > 0);
  assert.deepEqual(fresh.counts, first.counts);
}

test.concurrent(
  "annotations, reports and follow-ups preserve the original evidence",
  () => verify(formatsAndAnswers),
  30000,
);
test.concurrent(
  "HEAD, PR merge base, whole-tree audit and forced fresh check",
  () => verify(scopes),
  30000,
);

test.concurrent(
  "an inconclusive semantic contract leaves a gap and a confirmed failure takes precedence",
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
      assert(!gap.complete && gap.gaps.length && gap.completeness_reason);
      assert.equal(gap.counts.fail, 0);
      assert(gap.rows.some((row) => row.id === "mail.delivery" && row.state === "inconclusive"));
      for (const target of ["mail.delivery", "mail.delivery#retry"]) {
        const record = yield* answer((yield* p.run(invocation(["ask", target, "--json"]))).stdout);
        assert.equal(record.verdict, 2);
        assert.equal(record.exit, 0);
        assert.equal(record.run, gap.run);
        assert(record.record.includes("mail.delivery#retry"));
      }
      yield* p.write(orphan, retry);
      const mixed = yield* report(
        (yield* p.run(invocation(["check", "--json"], 1, "history"))).stdout,
      );
      assert(mixed.counts.inconclusive && mixed.counts.fail);
      assert(!mixed.complete);
      yield* p.write("tenet.toml", "invalid = [");
      yield* p.run(invocation(["check", "--json"], 3, "history"));
    }),
  30000,
);

test.concurrent(
  "standalone binary fails fast on check and ask without OPENROUTER_API_KEY",
  () =>
    verify(function* () {
      const p = yield* Candidate;
      yield* adopt();
      for (const argv of [["check"], ["check", "--json"], ["ask", "R1"], ["ask", "R1", "--json"]]) {
        const res = yield* p.run({ ...invocation(argv, 3), mode: "binary" });
        assert.match(res.stdout + res.stderr, /OPENROUTER_API_KEY/u);
      }
    }),
  15000,
);
