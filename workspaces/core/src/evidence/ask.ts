import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import { AskTarget, bindOriginal, buildAskReport, type ResolvedAskContext } from "./ask-report.ts";
import { assessmentContext } from "./assessment.ts";
import { authority } from "./transitions.ts";
import { coverage, isComparison } from "./coverage.ts";
import { decodeEvidence, Text } from "./decode.ts";
import { type EvidenceError, invalid } from "./errors.ts";
import { effectiveClauses } from "./policy-excerpt.ts";
import type { Finding } from "./report.ts";
import { verifiedEvidence } from "./restore.ts";
import type { Sealed } from "./seal.ts";

export const parseAskTarget = Effect.fnUntraced(function* (
  raw: string,
): Effect.fn.Return<AskTarget, EvidenceError> {
  const match = /^(R[\w.-]+)(?:\/(F[1-9]\d*))?$/u.exec(yield* decodeEvidence(Text, raw));
  if (match?.[1]) {
    const run = match[1];
    return match[2] ? { kind: "finding", run, finding: match[2] } : { kind: "run", run };
  }
  const policy = /^([^/#\s]+)(?:#([a-z0-9][a-z0-9-]*))?$/u.exec(raw);
  if (!policy?.[1]) return yield* invalid("Expected a run, run/finding or contract[#clause]");
  return { kind: "clause", contract: policy[1], clause: policy[2] ?? null };
});

function matches(target: AskTarget, clause: string) {
  if (target.kind !== "clause") return true;
  const prefix = target.contract + "#";
  return target.clause === null ? clause.startsWith(prefix) : clause === prefix + target.clause;
}

const selectFindings = Effect.fnUntraced(function* (
  target: AskTarget,
  run: string,
  findings: readonly Finding[],
) {
  if (target.kind !== "clause" && run !== target.run)
    return yield* invalid(`Expected sealed run ${target.run}`);
  if (target.kind !== "finding") return findings.filter((f) => matches(target, f.clause));
  const ask = `${run}/${target.finding}`;
  const finding = findings.find((f) => f.ask === ask);
  if (!finding) return yield* invalid(`No recorded finding ${ask}`);
  return [finding];
});

function applicable(inventory: C.Inventory, items: readonly C.Obligation[]) {
  const base: Pick<C.Obligation, "clause" | "scope">[] = [];
  const head: typeof base = [];
  for (const item of items) {
    if (item.cell.startsWith("base/")) base.push(item);
    else head.push(item);
    if (item.clause !== authority) continue;
    const change = inventory.policyChanges?.find((c) => c.clause === item.subject);
    if (!change) continue;
    head.push({ clause: authority, scope: "repository" });
    base.push({ clause: change.clause, scope: "file" });
    for (const clause of change.successors) head.push({ clause, scope: "file" });
  }
  return { base, head };
}

const requirements = Effect.fnUntraced(function* (
  data: Effect.Success<ReturnType<typeof verifiedEvidence>>,
  items: readonly C.Obligation[],
) {
  const {
    policies,
    manifest: { inventory },
  } = data;
  const { base, head } = applicable(inventory, items);
  const policy: ResolvedAskContext["policy"][number][] = [];
  for (const clause of yield* effectiveClauses(policies.get(inventory.basePolicy) ?? [], base))
    policy.push({ ...clause, side: "base" });
  for (const clause of yield* effectiveClauses(policies.get(inventory.policy) ?? [], head))
    policy.push({ ...clause, side: "head" });
  return policy;
});

export const resolveAskTarget = Effect.fn("tenet.evidence.resolveAskTarget")(function* (
  sealed: Sealed,
  raw: AskTarget,
) {
  const target = yield* decodeEvidence(AskTarget, raw);
  const data = yield* verifiedEvidence(sealed);
  const { report, manifest, proofs } = data;
  const { inventory, links, end } = manifest;
  const { run } = report;
  const findings = yield* selectFindings(target, run, report.findings);
  const finding = findings[0] ? structuredClone(findings[0]) : null;
  const anchor = finding && links[finding.id];
  const obligations = report.obligations.filter((row) =>
    target.kind === "finding" ? row.id === anchor : matches(target, row.clause),
  );
  const row = obligations.find((r) => r.id === anchor) ?? null;
  const selected = new Set(obligations.map((r) => r.id));
  const items = inventory.items.filter((item) => selected.has(item.id));
  const assessed = items.find((item) => item.id === anchor);
  const context: ResolvedAskContext = {
    target,
    run,
    end,
    finding,
    findings,
    row,
    obligations,
    runSnapshot: inventory.snapshot,
    snapshot: assessed ? assessmentContext(inventory, assessed).snapshot : inventory.snapshot,
    baseSnapshot: items.some(isComparison) ? inventory.baseSnapshot : null,
    complete: report.complete,
    coverage: coverage(obligations),
    proofs: [...proofs.values()].filter((proof) => selected.has(proof.obligation.id)),
    policy: yield* requirements(data, assessed ? [assessed] : items),
    emptyReason: inventory.emptyReason,
  };
  if (finding) yield* bindOriginal(context, finding);
  return context;
});

function label(target: AskTarget) {
  if (target.kind === "finding") return `${target.run}/${target.finding}`;
  if (target.kind === "run") return target.run;
  return target.clause ? `${target.contract}#${target.clause}` : target.contract;
}

function summary(context: ResolvedAskContext) {
  const { coverage: c, findings, run, end, runSnapshot, baseSnapshot, target } = context;
  const status = context.complete ? "complete" : "incomplete";
  const lines = [
    `Run ${run} (${end === "finished" ? status : end}) checked snapshot ${runSnapshot}.`,
  ];
  if (baseSnapshot) lines.push(`The base snapshot was ${baseSnapshot}.`);
  if (c.applicable === 0)
    lines.push(context.emptyReason ?? `No coverage recorded for ${label(target)}.`);
  else if (target.kind !== "finding")
    lines.push(
      `${label(target)} — ${c.requested} requested, ${c.holds} passed, ${c.violated} violated, ${c.unverified} unverified, ${c.excluded} excluded, ${c.reused} reused.`,
    );
  if (findings.length > 1)
    lines.push(`Recorded findings — ${findings.map((f) => f.ask).join(", ")}.`);
  for (const row of context.obligations) {
    if (row.reason) lines.push(`${row.clause} (${row.subject}, ${row.outcome}) — ${row.reason}`);
  }
  return lines;
}

const explanation = Effect.fnUntraced(function* (context: ResolvedAskContext) {
  const lines: string[] = [];
  const { finding, row, policy } = context;
  if (finding) {
    const proof = context.proofs.find((p) => p.obligation.id === row?.id);
    if (!proof) return yield* invalid("Missing finding proof");
    const [policySide, codeSide] = proof.obligation.cell.split("/");
    lines.push(
      `${finding.path}:${finding.line}:${finding.column} violates ${finding.clause}. ${finding.ask}`,
      "Observed — " + finding.observed,
      "Advisory guidance — " + finding.guidance,
      `Tenet checked the ${codeSide} code against the ${policySide} policy.`,
      "Expected — " + finding.expected,
      "Consequence — " + finding.consequence,
      "Recorded evidence — " + finding.evidence.join(", "),
    );
  } else lines.push("No finding was recorded for this target. A JSON answer requires a finding.");
  lines.push(...summary(context));
  for (const clause of policy) {
    lines.push(
      `Authoritative requirement ${clause.id} (${clause.side} policy, ${clause.path})\n${clause.text}`,
    );
  }
  if (!policy.length)
    lines.push("Authoritative policy text is unavailable in this seal for this target.");
  else if (finding?.clause === authority && !policy.some((c) => c.side === "base"))
    lines.push("The base requirement text is unavailable in this seal.");
  lines.push(
    "Hypothetical alternatives and later edits remain unverified. Run tenet check after editing.",
  );
  return lines.join("\n");
});

export const deterministicAnswer = Effect.fn("tenet.evidence.deterministicAnswer")(function* (
  context: ResolvedAskContext,
  question: string | null,
) {
  const prompt = question ?? `What did Tenet record for ${label(context.target)}?`;
  const text = yield* explanation(context);
  if (!context.finding) return { report: null, text, question: prompt };
  const report = yield* buildAskReport({
    context,
    question: prompt,
    answer: text,
    recommendations: [context.finding.guidance],
  });
  return { report, text, question: prompt };
});
