import { Effect } from "effect";
import { fingerprint, type Digest } from "../../snapshot/index.ts";
import { ContractDecisionError } from "./errors.ts";
import {
  decisionsPath,
  type CeilingRatchet,
  type Decision,
  type DecisionRecord,
} from "./decisions.ts";
import type { Policy } from "./policy-schema.ts";
import type { PolicyIndex } from "./requirements.ts";

function ratchetError(message: string) {
  return new ContractDecisionError({ path: decisionsPath, message });
}

export function validateApproval(index: PolicyIndex, record: CeilingRatchet) {
  const entry = index.entries.get(record.authority);
  if (!entry || entry.contract.owner !== record.owner)
    return ratchetError("Ceiling adoption requires the owner of " + record.authority + ".");
  if (entry.effective !== record.from)
    return ratchetError("The ceiling approval for " + record.authority + " is out of date.");
  return Effect.void;
}

export function validateTransition(prior: CeilingRatchet | undefined, next: CeilingRatchet) {
  if (!prior) return Effect.void;
  if (prior.owner !== next.owner || prior.authority !== next.authority || prior.id !== next.id)
    return ratchetError("Cannot replace the controlling ceiling authority.");
  if (prior.seed !== next.seed || next.rules.some((rule) => !prior.rules.includes(rule)))
    return ratchetError("Cannot advance the ceiling seed or expand an active ratchet.");
  return Effect.void;
}

type Context = {
  base: PolicyIndex;
  head: PolicyIndex;
  links: ReadonlyMap<string, ReadonlySet<string>>;
};

function bound(binding: DecisionRecord["from"], id: string) {
  return typeof binding === "string" ? binding : binding[id];
}

function approvedSource(ctx: Context, d: DecisionRecord, id: string) {
  const entry = ctx.base.entries.get(id);
  if (!entry || entry.contract.owner !== d.owner || entry.contract.root !== d.root) return false;
  if (bound(d.from, id) !== entry.effective) return false;
  const declared = ctx.links.get(id);
  return (
    !declared?.size ||
    (d.successor.length === declared.size && d.successor.every((next) => declared.has(next)))
  );
}

function decisionDisposition(successors: Readonly<Record<string, Digest>>) {
  return fingerprint({ successors });
}

function approved(ctx: Context, d: DecisionRecord) {
  if (d.successor.length && !d.to && !d.disposition) return false;
  if (!d.replaces.every((id) => approvedSource(ctx, d, id))) return false;
  return approvedDestination(ctx, d);
}
function approvedDestination(ctx: Context, d: DecisionRecord) {
  const revisions: Record<string, Digest> = {};
  for (const next of d.successor) {
    const revision = ctx.head.entries.get(next)?.effective;
    if (!revision) return false;
    if (typeof d.to === "object" && d.to[next] !== revision) return false;
    revisions[next] = revision;
  }
  if (typeof d.to === "string" && d.to !== destination(Object.values(revisions))) return false;
  return !d.disposition || d.disposition === decisionDisposition(revisions);
}

export function destination(revisions: readonly Digest[]) {
  return revisions.length > 1 ? fingerprint(revisions) : (revisions[0] ?? null);
}

function scoped(record: DecisionRecord | Decision): record is DecisionRecord {
  if (record.root === undefined) return false;
  const prefix = record.root ? record.root + "/" : "";
  return record.file === prefix + ".contracts/decisions.yaml";
}

export function matchDecisions(ctx: Context) {
  const matches = new Map<string, Decision | null>();
  for (const record of ctx.head.policy.decisions ?? []) {
    if (!scoped(record) || !approved(ctx, record)) continue;
    const { id, owner, replaces, successor, reason } = record;
    // The sealed change describes one predecessor. The policy retains the complete approval.
    for (const prior of replaces) {
      const from = ctx.base.entries.get(prior)?.effective;
      if (!from) continue;
      const match = { id, owner, replaces, successor, reason, from };
      matches.set(prior, matches.has(prior) ? null : match);
    }
  }
  return matches;
}

export function roleAuthority(base: Policy, head: Policy) {
  const from = fingerprint(base.config?.roles ?? {});
  const to = fingerprint(head.config?.roles ?? {});
  const owners = [...new Set(base.contracts.filter((c) => !c.root).map((c) => c.owner))].sort();
  const matches = head.decisions?.filter(
    (d) =>
      scoped(d) &&
      d.file === decisionsPath &&
      d.replaces[0] === "roles" &&
      owners.includes(d.owner) &&
      d.from === from &&
      d.to === to,
  );
  const record = matches?.length === 1 ? matches[0] : undefined;
  let decision: Decision | null = null;
  if (record) {
    const { id, owner, reason, replaces, successor } = record;
    decision = { id, owner, reason, replaces, successor, from };
  }
  return { owners, decision, from, to };
}
