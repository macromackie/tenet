import { Effect, Schema } from "effect";
import { GitOid } from "../snapshot/index.ts";
import { fingerprint, Digest } from "../snapshot/index.ts";
import { yaml } from "./frontmatter.ts";
import { ContractDecisionError, invalid } from "./errors.ts";
import type { Policy } from "./policy.ts";
import type { PolicyIndex } from "./changes.ts";
import { ClauseId, decode, distinctIds, Relative, Root, Text } from "./validate.ts";

export const DecisionTarget = Schema.Union([ClauseId, Schema.Literal("roles")]);
const Successors = Schema.Array(DecisionTarget).check(Schema.isUnique());
const Revisions = Schema.Record(ClauseId, Digest);
const Binding = Schema.Union([Digest, Revisions]);
const fields = {
  id: Text,
  owner: Text,
  replaces: Successors.check(Schema.isMinLength(1)),
  successor: Successors,
  reason: Text,
};
export const Decision = Schema.Struct({
  ...fields,
  file: Schema.optionalKey(Relative),
  root: Schema.optionalKey(Root),
  from: Digest,
});
export type Decision = typeof Decision.Type;

function binds(binding: typeof Binding.Type, ids: readonly string[], combined: boolean) {
  if (typeof binding === "string") return ids.length === 1 || (combined && ids.length > 1);
  return (
    Object.keys(binding).length === ids.length && ids.every((id) => Object.hasOwn(binding, id))
  );
}

const approval = {
  ...fields,
  from: Binding,
  to: Schema.optionalKey(Binding),
  disposition: Schema.optionalKey(Digest),
};
function reclassification(row: typeof DecisionRecord.Type) {
  return (
    (row.root === "" &&
      row.replaces.length === 1 &&
      row.replaces[0] === "roles" &&
      row.successor.length === 1 &&
      row.successor[0] === "roles" &&
      typeof row.from === "string" &&
      typeof row.to === "string" &&
      !row.disposition) ||
    "A root roles decision must bind roles to roles with from and to digests"
  );
}
export const DecisionRecord = Schema.Struct({
  ...approval,
  file: Relative,
  root: Root,
}).check(
  Schema.makeFilter((row) => {
    if (row.replaces.includes("roles") || row.successor.includes("roles"))
      return reclassification(row);
    if (!binds(row.from, row.replaces, false)) return "Invalid decision.from binding";
    return (
      row.to === undefined || binds(row.to, row.successor, true) || "Invalid decision.to binding"
    );
  }),
);
export type DecisionRecord = typeof DecisionRecord.Type;

export const CeilingRule = Schema.Literals([
  "universal@1#file-ceiling",
  "universal@1#function-ceiling",
]);
export const CeilingRatchet = Schema.Struct({
  id: Text,
  owner: Text,
  authority: ClauseId,
  from: Digest,
  seed: GitOid,
  rules: Schema.Array(CeilingRule).check(Schema.isMinLength(1), Schema.isUnique()),
  reason: Text,
});
export type CeilingRatchet = typeof CeilingRatchet.Type;
const decisionsPath = ".contracts/decisions.yaml";

const Document = Schema.Struct({
  ceiling_ratchet: Schema.optionalKey(CeilingRatchet),
  decisions: Schema.Array(
    Schema.Struct({ ...approval, successor: Schema.Union([Successors, Revisions]) }),
  ).check(Schema.makeFilter(distinctIds)),
});

function mapped(
  value: typeof Successors.Type | typeof Revisions.Type,
): value is typeof Revisions.Type {
  return !Array.isArray(value);
}

export const parseDecisionDocument = Effect.fn("tenet.contracts.parseDecisionDocument")(function* (
  path: string,
  source: string,
) {
  const parse = Effect.gen(function* () {
    const file = yield* decode(Relative, path);
    const text = yield* decode(Schema.String, source);
    const data = yield* decode(Document, yield* yaml(text.replaceAll("\r\n", "\n")));
    const root = file.split("/").slice(0, -2).join("/");
    if (data.ceiling_ratchet && file !== decisionsPath)
      return yield* invalid("Only the root can adopt a ceiling ratchet");
    const decisions = yield* Effect.forEach(data.decisions, (row) => {
      const { successor } = row;
      if (mapped(successor) && row.to !== undefined) return invalid("Duplicate successor binding");
      const record = { ...row, file, root, replaces: [...row.replaces].sort() };
      if (mapped(successor))
        return decode(DecisionRecord, {
          ...record,
          successor: Object.keys(successor).sort(),
          to: successor,
        });
      return decode(DecisionRecord, { ...record, successor: [...successor].sort() });
    });
    if (data.ceiling_ratchet && decisions.some((d) => d.id === data.ceiling_ratchet?.id))
      return yield* invalid("Duplicate ceiling ratchet decision id");
    return { decisions, ratchet: data.ceiling_ratchet };
  });
  return yield* parse.pipe(
    Effect.mapError(
      (cause) =>
        new ContractDecisionError({
          path,
          message: `Invalid decisions in ${path}: ${cause.message}`,
          cause,
        }),
    ),
  );
});

function ratchetError(message: string) {
  return new ContractDecisionError({ path: decisionsPath, message });
}

export function authorityDigest(index: PolicyIndex, record: CeilingRatchet) {
  const entry = index.entries.get(record.authority);
  if (!entry || entry.contract.owner !== record.owner)
    return ratchetError("Ceiling adoption requires the owner of " + record.authority + ".");
  return Effect.succeed(entry.effective);
}

export function staleApproval(record: CeilingRatchet) {
  return ratchetError(
    "The ceiling approval for " +
      record.authority +
      " is out of date. Run tenet sync --dry-run to view the updated digest.",
  );
}

export function validateTransition(prior: CeilingRatchet | undefined, next: CeilingRatchet) {
  if (!prior) return Effect.void;
  if (prior.owner !== next.owner || prior.authority !== next.authority || prior.id !== next.id)
    return ratchetError("Cannot replace the controlling ceiling authority");
  if (prior.seed !== next.seed || next.rules.some((rule) => !prior.rules.includes(rule)))
    return ratchetError("Cannot advance the ceiling seed or expand an active ratchet");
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
