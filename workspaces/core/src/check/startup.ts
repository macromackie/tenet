import type { PlanClaim } from "../contracts/index.ts";
import type { Command } from "./commands.ts";
import { exact, type Tx, type Work } from "./coverage.ts";
import { probe } from "./findings.ts";
import { gap } from "./plan.ts";
export function seed(
  tx: Tx,
  cmd: Extract<Command, { kind: "invalidate" | "reuse" | "unaffected" }>,
) {
  const c = tx.claims.get(cmd.claim);
  if (!c || c.state !== "pending") return "Not pending";
  if (cmd.kind === "invalidate") {
    c.why = [...cmd.why];
    return;
  }
  if (cmd.kind === "unaffected") {
    const r = tx.rules.get(c.id);
    if (r?.disposition !== "unaffected" || cmd.proof !== tx.plan.id || cmd.reason !== r.reason)
      return "Unproven exclusion";
    c.state = "unaffected";
    c.why = [{ kind: "impact", key: c.clause, before: null, after: cmd.proof, detail: cmd.reason }];
  } else {
    const issue = carry(tx, c, cmd);
    if (issue) return issue;
  }
  c.complete = true;
  c.settled = true;
  return;
}
export function prepare(tx: Tx, cmd: Extract<Command, { kind: "prepare" }>) {
  const pending = tx.doc.claims.filter((c) => c.state === "pending").map((c) => c.id);
  if (
    !exact(
      pending,
      cmd.entries.map((e) => e.claim),
    )
  )
    return "Incomplete startup";
  for (const entry of cmd.entries) {
    const error = seed(tx, entry);
    if (error) return error;
    const c = tx.claims.get(entry.claim);
    const rule = tx.rules.get(entry.claim);
    if (!rule || !c) return "Unknown claim";
    if (!c.settled) start(c, rule, cmd.authorized);
  }
  return settleHits(tx, cmd.hits ?? []);
}
function settleHits(tx: Tx, hits: NonNullable<Extract<Command, { kind: "prepare" }>["hits"]>) {
  for (const { target, object, receipt } of hits) {
    if (!tx.doc.activity.targets.includes(target)) return "Unexpected cached target";
    const error = probe(tx, target, object, receipt, true);
    if (error) return error;
  }
  return;
}
function start(c: Work, rule: PlanClaim, authorized: boolean) {
  c.state = "running";
  if (rule.disposition === "gap") c.gaps.push(gap(c.id, rule.reason ?? "Unresolved plan"));
  else if (!authorized && rule.binding.kind === "semantic")
    c.gaps.push(
      gap(
        c.id,
        "No provider API key configured (set OPENROUTER_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY)",
        "provider",
      ),
    );
}
function carry(tx: Tx, c: Work, cmd: Extract<Command, { kind: "reuse" }>) {
  if (
    cmd.origin.claim !== c.id ||
    !exact(
      cmd.refs.map((e) => e.id),
      cmd.origin.evidence,
    ) ||
    !cmd.refs.length
  )
    return "Invalid carry";
  c.state = "unchanged";
  c.why = [];
  c.origin = cmd.origin;
  c.dependencies = cmd.dependencies;
  c.covered = [c.subjects];
  for (const e of cmd.refs) {
    if (e.claim !== c.id || e.cell !== c.cell) return "Foreign evidence";
    const id = "E" + (tx.doc.evidence.length + 1);
    tx.doc.evidence.push({ ...e, id, origin: cmd.origin });
    c.evidence.push(id);
    if (e.receipt && e.conversation === null && !c.receipts.includes(e.receipt))
      c.receipts.push(e.receipt);
  }
  return;
}
