import { isDeepStrictEqual } from "node:util";
import type { CheckReport } from "@tenet/core/check";
import { Effect } from "effect";
import { expectThat } from "../errors.ts";
import { examples, invocation } from "./examples.ts";
import { Candidate } from "./candidate.ts";
import { answer, report, status } from "./schemas.ts";

function verifiedAudit({ scope, complete, maintenance }: CheckReport) {
  return (
    scope === "all" &&
    complete &&
    !!maintenance &&
    maintenance.score.decided > 0 &&
    maintenance.results.some(
      ({ audit }) => audit?.fast.state === "completed" && audit.decision.state === "completed",
    ) &&
    maintenance.trendAvailability?.reason === "no-prior-run" &&
    maintenance.testTrends.current?.reconciliationComplete === true
  );
}

const repositoryAudit = Effect.fn("tenet.web.repositoryAudit")(function* () {
  const project = yield* Candidate;
  const audit = yield* report((yield* project.run(examples.audit)).stdout);
  yield* expectThat(verifiedAudit(audit), "Incomplete repository audit");
  yield* expectThat(audit.spend.requests > 0, "Expected recorded coordinator and judge requests");
  yield* expectThat(
    !!audit.diagnostics?.prePublication?.analysis?.summaryHits,
    "Missing analysis reuse",
  );
  const current = yield* status((yield* project.run(invocation(["status", "--json"]))).stdout);
  yield* expectThat(
    current.rubric?.run === audit.run &&
      isDeepStrictEqual(current.rubric.score, audit.maintenance?.score),
    "Status does not match the verified audit",
  );
  const lookup = invocation(["ask", audit.run, "--json"]);
  const saved = yield* answer((yield* project.run(lookup)).stdout);
  yield* expectThat(
    isDeepStrictEqual(saved.rubric, audit.maintenance?.results),
    "Missing rubric provenance",
  );
});

export const scopes = Effect.fn("tenet.web.scopes")(function* () {
  const project = yield* Candidate;
  yield* project.git("update-ref", "refs/remotes/origin/main", "HEAD");
  const base = yield* project.git("rev-parse", "HEAD");
  const pr = yield* report((yield* project.run(examples.pullRequest)).stdout);
  yield* expectThat(
    pr.scope === "changed" && !pr.maintenance && pr.baseSha === base,
    "Unexpected PR comparison",
  );
  yield* repositoryAudit();
  const fresh = yield* report((yield* project.run(examples.fresh)).stdout);
  yield* expectThat(
    fresh.complete &&
      !fresh.replayedFrom &&
      fresh.probes.hits === 0 &&
      fresh.diagnostics?.prePublication?.analysis?.summaryHits === 0,
    "Unexpected reuse",
  );
});
