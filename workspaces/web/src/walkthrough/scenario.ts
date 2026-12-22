import { isDeepStrictEqual } from "node:util";
import type { CheckReport, AskReport } from "@tenet/core/check";
import { Effect } from "effect";
import { expectThat, WebBuildError } from "../errors.ts";
import {
  command,
  corrected,
  examples,
  invocation,
  mail,
  manifest,
  orphan,
  provider,
  question,
  retry,
  sibling,
  type Invocation,
  type Walkthrough,
} from "./examples.ts";
import { Candidate } from "./candidate.ts";
import { scopes } from "./scopes.ts";
import { answer, report, status, sync } from "./schemas.ts";

export const adopt = Effect.fn("tenet.web.adopt")(function* () {
  const project = yield* Candidate;
  const preview = (yield* project.run(examples.preview)).stdout;
  const plan = yield* sync((yield* project.run(examples.previewJson)).stdout);
  yield* expectThat(
    plan.outcome === "preview" && !plan.written && plan.before === null,
    "Invalid preview",
  );
  yield* expectThat(preview.includes(plan.after), "Preview differs from proposed configuration");
  const adopt = (yield* project.run(examples.adopt)).stdout.trimEnd();
  const config = yield* project.read("tenet.toml");
  yield* expectThat(
    config === plan.after && adopt.includes("updated"),
    "Adoption differs from preview",
  );
  yield* expectThat(/use = \["universal@1"\]/.test(config), "Expected universal rules alone");
  yield* project.write("package.json", manifest);
  yield* project.write(".gitignore", ".tenet/");
  yield* project.git("add", "package.json", "tenet.toml", ".gitignore");
  yield* project.git("commit", "-qm", "Adopt");
  const rules = plan.selected.flatMap((standard) => standard.rules.map((rule) => rule.clause));
  return { preview: preview.split("\n").slice(0, 2).join("\n"), adopt, rules };
});

const placement = Effect.fn("tenet.web.placement")(function* (planned: boolean) {
  const project = yield* Candidate;
  const { guide } = yield* status((yield* project.run(examples.placement)).stdout);
  if (guide?.owner !== "mailer" || guide.path !== mail || guide.hypothetical !== planned)
    return yield* new WebBuildError({ message: "Unexpected provider placement" });
  const text = (yield* project.run(examples.status)).stdout;
  const excerpt = [
    mail + (planned ? " (planned)" : ""),
    "Owner  " + guide.owner + " · " + guide.role,
  ].join("\n");
  yield* expectThat(text.includes(excerpt), "Status text differs from placement");
  return excerpt;
});

const check = Effect.fn("tenet.web.check")(function* (call: Invocation) {
  const project = yield* Candidate;
  const { stdout, stderr } = yield* project.run(call);
  const run = /^(R\d+)  changed against HEAD/mu.exec(stderr)?.[1];
  if (!run) return yield* new WebBuildError({ message: "Missing check milestone" });
  const result = yield* project.saved(run);
  const { total } = result.counts;
  for (const row of result.rows) {
    const skipped =
      result.replayedFrom !== null || row.state === "unchanged" || row.state === "unaffected";
    yield* expectThat(
      skipped ? row.elapsedMs === 0 : row.elapsedMs > 0,
      "Invalid timing for " + row.id,
    );
  }
  const settled = run + "  " + total + "/" + total + " settled";
  yield* expectThat(stderr.includes(settled), "Incorrect settled count");
  yield* expectThat(
    result.exit === call.expectedExit && stdout.trimEnd().endsWith("exit " + result.exit),
    "Inconsistent exit",
  );
  const summary = stdout.split("\n").find((line) => line.startsWith(total + " rows"));
  if (!summary) return yield* new WebBuildError({ message: "Missing checklist summary" });
  const { unchanged, pass, fail, unaffected, inconclusive } = result.counts;
  const expected = [total, unchanged, pass, fail, 0, unaffected, inconclusive];
  const actual = summary.match(/\d+/gu)?.map(Number);
  yield* expectThat(isDeepStrictEqual(expected, actual), "Summary differs from checklist");
  return { stdout, stderr, result, settled, summary };
});

const topologyGap = Effect.fnUntraced(function* (result: CheckReport, stdout: string) {
  const gap = result.gaps.find((g) => g.reason.includes("topology"));
  if (!gap || !stdout.includes(gap.reason) || result.complete || result.counts.inconclusive !== 1)
    return yield* new WebBuildError({ message: "Missing topology gap" });
  return gap.reason;
});

export const violate = Effect.fn("tenet.web.violate")(function* () {
  const project = yield* Candidate;
  yield* project.write(mail, provider);
  yield* project.write(orphan, retry);
  const { stdout, stderr, result, settled, summary } = yield* check(examples.failure);
  const [finding] = result.findings;
  if (!finding || finding.location?.path !== orphan || !finding.blocking)
    return yield* new WebBuildError({ message: "Missing misplaced helper finding" });
  const target = result.run + "/" + finding.id;
  const diagnostic = stderr.split("\n").find((line) => line.startsWith("FAIL  " + target));
  if (!diagnostic || stderr.indexOf(diagnostic) >= stderr.indexOf(settled))
    return yield* new WebBuildError({ message: "Expected early diagnostic before settlement" });
  yield* expectThat(
    finding.clauses.includes("universal@1#no-orphan-helpers") &&
      stdout.includes(finding.expected) &&
      stdout.includes("tenet ask " + target) &&
      diagnostic.includes(finding.observed),
    "Diagnostic differs from the saved finding",
  );
  const gap = yield* topologyGap(result, stdout);
  const output = [diagnostic, settled, summary].join("\n");
  return {
    result,
    finding,
    target,
    output,
    gap,
    summary: stdout.split("\n").slice(0, 3).join("\n"),
  };
});

type Violation = Effect.Success<ReturnType<typeof violate>>;

const citedClause = Effect.fnUntraced(function* ({ result, finding }: Violation, data: AskReport) {
  const citation = data.citations.find((c) => c.finding === finding.id && c.run === result.run);
  const claim = result.claims.find((c) => c.findings.includes(finding.id));
  if (
    !citation?.artifact ||
    !claim?.receipts.includes(citation.artifact) ||
    !isDeepStrictEqual(citation.location, finding.location)
  )
    return yield* new WebBuildError({ message: "Answer does not cite the original evidence" });
  return claim.clause;
});

const explain = Effect.fn("tenet.web.explain")(function* (violation: Violation) {
  const { target, result, finding } = violation;
  const project = yield* Candidate;
  const lookup = invocation(["ask", target]);
  const { stdout } = yield* project.run(lookup);
  const data = yield* answer((yield* project.run(invocation([...lookup.argv, "--json"]))).stdout);
  const clause = yield* citedClause(violation, data);
  yield* expectThat(
    data.verdict === result.exit &&
      data.exit === 0 &&
      data.snapshot === result.head &&
      data.record.includes(finding.observed) &&
      data.record.includes(finding.expected) &&
      stdout.includes(data.record),
    "Answer differs from saved report",
  );
  const lines = stdout
    .split("\n")
    .filter((line) => line.startsWith(clause) || line.startsWith(target));
  yield* expectThat(lines.length === 2, "Expected clause and source citation");
  // Probe order assigns run-local evidence numbers. Verify the live ID before excerpting the source.
  const citation = lines.find((line) => line.startsWith(target));
  const evidence = citation?.split(" · ").at(-1);
  if (!evidence || !finding.evidence.includes(evidence))
    return yield* new WebBuildError({ message: "Unexpected source evidence ID" });
  return {
    inspect: {
      note: "Where did the check find the helper?",
      command: command(lookup),
      output: lines
        .map((line) => (line === citation ? line.slice(0, -evidence.length - 3) : line))
        .join("\n"),
    },
    followUp: yield* followUp(violation),
  };
});

const followUp = Effect.fn("tenet.web.followUp")(function* ({ target, result }: Violation) {
  const project = yield* Candidate;
  const follow = invocation(["ask", target, question], 0);
  const response = yield* project.run(follow);
  const answered = yield* answer(
    (yield* project.run(invocation([...follow.argv, "--json"], 0))).stdout,
  );
  if (
    !answered.answer ||
    !response.stdout.includes(answered.answer) ||
    answered.question !== question ||
    !answered.usedModel ||
    answered.missing.length > 0 ||
    answered.citations.length === 0 ||
    answered.verdict !== result.exit
  )
    return yield* new WebBuildError({ message: "Missing grounded follow-up answer" });
  return { note: "Ask a follow-up question.", command: command(follow), output: answered.answer };
});

const recheck = Effect.fn("tenet.web.recheck")(function* (failed: string) {
  const project = yield* Candidate;
  yield* project.move(orphan, sibling);
  yield* project.write(mail, corrected);
  const fixed = yield* check(examples.success);
  yield* expectThat(
    fixed.result.complete && fixed.result.previous === failed && !fixed.result.gaps.length,
    "Incomplete fix",
  );
  const { result, stdout, summary } = yield* check(examples.success);
  const reused = result.rows.find(
    (row) => row.state === "unchanged" && row.id === "universal@1#no-orphan-helpers",
  );
  const line = "✓ unchanged since " + fixed.result.run + "  " + reused?.id;
  yield* expectThat(
    result.replayedFrom === fixed.result.run &&
      result.counts.unaffected > 0 &&
      reused?.since === fixed.result.run &&
      stdout.includes(line) &&
      result.spend.requests === 0,
    "Missing verified reuse",
  );
  return {
    fix: {
      note: "Move retry.ts beside mail.ts and fix the import.",
      command: command(examples.success),
      output: fixed.summary,
    },
    replay: {
      note: "Run the same check without editing.",
      command: command(examples.success),
      output: [line, summary].join("\n"),
    },
  };
});

const verifyReply = Effect.fn("tenet.web.verifyReply")(function* (target: string) {
  const project = yield* Candidate;
  const reply = invocation(
    ["check", target, "Moved retry.ts beside mail.ts", "--json"],
    0,
    "history",
  );
  const reviewed = yield* report((yield* project.run(reply)).stdout);
  yield* expectThat(
    reviewed.recheck?.target === target && reviewed.recheck.state === "pass",
    "Reply did not verify the fix",
  );
  return command(reply);
});

export const walkthrough = Effect.fn("tenet.web.walkthrough")(function* (): Effect.fn.Return<
  Walkthrough,
  WebBuildError,
  Candidate
> {
  const project = yield* Candidate;
  const { rules, ...adoption } = yield* adopt();
  const future = yield* placement(true);
  const violation = yield* violate();
  const rows = violation.result.rows.map((row) => row.id);
  yield* expectThat(
    isDeepStrictEqual(new Set(rows), new Set(rules)),
    "Checklist differs from adopted rules",
  );
  const existing = yield* placement(false);
  const { inspect, followUp } = yield* explain(violation);
  const correction = yield* recheck(violation.result.run);
  yield* scopes();
  const reply = yield* verifyReply(violation.target);
  const blocked = yield* project.run({ ...examples.preview, expectedExit: 1 });
  yield* expectThat(
    blocked.stdout.includes("Missing tsconfig.json"),
    "Unexpected TypeScript preview",
  );
  return {
    ...adoption,
    existing,
    followUp,
    gap: violation.gap,
    summary: violation.summary,
    reply,
    scenes: {
      plan: {
        note: "Plan a new mail provider.",
        command: command(examples.status),
        output: future,
      },
      failure: {
        note: "Tenet flags retry.ts before the checklist settles.",
        command: command(examples.failure),
        output: violation.output,
      },
      inspect,
      ...correction,
    },
  };
});
