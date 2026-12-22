import type { Delivery } from "../evidence/consultation-records.ts";
import { Effect, Schema } from "effect";
import { isDeepStrictEqual } from "node:util";
import { hashBytes, type Digest } from "../../snapshot/index.ts";
import {
  semanticStandard,
  type Project,
  type PlanClaim,
  type ChecklistPlan,
} from "../../contracts/index.ts";
import { Location } from "../../tools/index.ts";
import { matcher, searchDomain, type Matcher, type SearchSpec } from "../evidence/search.ts";
import { problem, failure, type CheckError } from "../evidence/check-errors.ts";
import type { Evidence } from "../evidence/evidence-records.ts";
import type { ChecklistDoc } from "./checklist-document.ts";
import { standardEvidence } from "../evidence/curation.ts";
import { validateOp, type Command, type Op } from "./commands.ts";
import { type Source, indexSource, utf8 } from "../evidence/source-spans.ts";

function binding(e: Evidence, claim: PlanClaim, excerpt: Uint8Array) {
  return (
    e.claim === claim.id && e.cell === claim.cell && hashBytes(excerpt) === e.excerpt && !e.origin
  );
}
function permitted(claim: PlanClaim, e: Evidence) {
  return e.kind !== "policy" || !!(e.location && claim.policyPaths.includes(e.location.path));
}
type Get = (digest: Digest) => Effect.Effect<Uint8Array, CheckError>;
const claims = new WeakMap<ChecklistPlan, Map<Digest, PlanClaim>>();
const indexes = new WeakMap<Project, { sources: Map<Digest, Source>; bytes: number }>();
function validationIndex(project: Project) {
  return indexes.getOrInsertComputed(project, () => ({ sources: new Map(), bytes: 0 }));
}
const sourceFor = Effect.fnUntraced(function* (
  index: ReturnType<typeof validationIndex>,
  id: Digest,
  get: Get,
) {
  const { sources } = index;
  const cached = sources.get(id);
  if (cached) {
    sources.delete(id);
    sources.set(id, cached);
    return cached;
  }
  const data = yield* get(id);
  if (hashBytes(data) !== id) return yield* problem("Source mismatch");
  const source = indexSource(data);
  const limit = 32 * 1024 * 1024;
  const cost = (s: Source) => 256 + s.size * 24;
  if (cost(source) > limit || sources.has(id)) return source;
  while (index.bytes + cost(source) > limit) {
    const oldest = sources.entries().next().value;
    if (!oldest) break;
    sources.delete(oldest[0]);
    index.bytes -= cost(oldest[1]);
  }
  sources.set(id, source);
  index.bytes += cost(source);
  return source;
});
const validateObservation = Effect.fn("tenet.check.observe")(function* (
  project: Project,
  claim: PlanClaim,
  e: Evidence,
  excerpt: Uint8Array,
  sources: ReturnType<typeof validationIndex>,
) {
  if (!binding(e, claim, excerpt)) return yield* problem("Invalid observation binding");
  const view = project[e.side];
  if (!permitted(claim, e)) return yield* problem("Unrelated policy");

  if (!e.location) {
    if (!unlocated(e, view.snapshot.id)) return yield* problem("Unbound observation");
    return e;
  }
  const file = view.snapshot.projectedFile(e.location.path);
  if (!file || file.hash !== e.source || file.mode === "symlink")
    return yield* problem("Source mismatch");
  const source = yield* sourceFor(sources, e.source, (id) =>
    view.snapshot.bytes(id).pipe(Effect.mapError(failure)),
  );
  if (e.kind === "search") yield* verifyMatch(view, e, source, e.location);
  if (!validRange(source, e, e.location, utf8.decode(excerpt)))
    return yield* problem("Invalid excerpt or UTF-16 span");
  return e;
});
function validRange(source: Source, e: Evidence, loc: Location, text: string) {
  const r = e.range;
  if (r && (r.end - r.start !== text.length || r.end > r.total || r.end < r.total !== e.truncated))
    return false;
  return !!text.trim() && source.span(loc, text, r?.startByte, r?.endByte);
}
export const validate = Effect.fn("tenet.check.validate")(function* (
  project: Project,
  plan: ChecklistPlan,
  doc: ChecklistDoc,
  raw: unknown,
  get: Get,
) {
  const op = yield* validateOp(raw);
  const cmd = op.command;
  if (cmd.kind === "observe") {
    const displayed = cmd.delivery
      ? yield* verifyDelivery(cmd.delivery, yield* get(cmd.delivery.text), cmd.evidence)
      : null;
    const sources = validationIndex(project);
    const rules = claims.getOrInsertComputed(
      plan,
      () => new Map(plan.claims.map((c) => [c.id, c])),
    );
    for (const e of cmd.evidence) {
      const rule = rules.get(e.claim);
      if (!rule) return yield* problem("Unknown claim");
      if (e.kind === "policy" && semanticStandard(rule))
        yield* verifyStandard(project, rule, e, displayed);
      yield* validateObservation(project, rule, e, yield* get(e.excerpt), sources);
    }
  }
  yield* validateAnchors(doc, op, get);
  return op;
});

const verifyStandard = Effect.fnUntraced(function* (
  project: Project,
  rule: PlanClaim,
  e: Evidence,
  displayed: typeof envelope.Type | null,
) {
  if (e.location?.path !== "tenet.toml") return;
  const expected = yield* standardEvidence(project, rule, e.side).pipe(Effect.mapError(failure));
  if (!expected || !displayed || !e.consultation || !matchesStandard(displayed, expected))
    return yield* problem("Missing frozen standard or trigger evidence");
});

function unlocated(e: Evidence, id: Evidence["source"]) {
  return !["file", "search", "policy"].includes(e.kind) && (e.receipt !== null || e.source === id);
}

function inDomain(view: Project["head"], e: Evidence, loc: Location, spec: SearchSpec) {
  return searchDomain(view.snapshot, spec).some(
    (m) => m.path === loc.path && m.entry?.hash === e.source && m.entry.mode !== "symlink",
  );
}
function query(e: Evidence) {
  if (!e.search || !e.search.match || !e.search.spec || e.truncated) return;
  const { spec, match, term, scope } = e.search;
  if (
    spec.mode === "glob" ||
    spec.side !== e.side ||
    spec.term !== term ||
    (spec.scope ?? null) !== scope
  )
    return;
  return { spec, match };
}
const verifyMatch = Effect.fnUntraced(function* (
  view: Project["head"],
  e: Evidence,
  source: Source,
  loc: Location,
) {
  const checked = query(e);
  if (!checked || !inDomain(view, e, loc, checked.spec))
    return yield* problem("Invalid search domain");
  const { spec, match } = checked;
  if (!context(loc, match, spec.context ?? 0) || !isDeepStrictEqual(e.search?.matches, [loc.path]))
    return yield* problem("Invalid context");
  if (source.size > 1048576 || !validHit(source, match, yield* matcher(spec)))
    return yield* problem("Unverified search match");
});
function validHit({ text, position }: Source, match: Location, find: Matcher) {
  const start = position(match.line, match.column),
    end = position(match.endLine, match.endColumn);
  if (start === null || end === null || end <= start) return false;
  for (const hit of find(text)) if (hit.start === start && hit.end === end) return true;
  return false;
}
function context(loc: Location, match: Location, count: number) {
  return (
    loc.path === match.path &&
    loc.line <= match.line &&
    loc.endLine >= match.endLine &&
    match.line - loc.line <= count &&
    loc.endLine - match.endLine <= count &&
    (match.line !== loc.line || match.column >= loc.column) &&
    (match.endLine !== loc.endLine || match.endColumn <= loc.endColumn)
  );
}
const displayed = Schema.Struct({ text: Schema.String, location: Location });
const envelope = Schema.fromJsonString(
  Schema.Struct({
    standards: Schema.optionalKey(Schema.Array(Schema.Unknown)),
    standard: Schema.optionalKey(Schema.String),
    adoption: Schema.optionalKey(Schema.Array(Schema.String)),
    requirement: Schema.optionalKey(Schema.String),
    triggers: Schema.optionalKey(Schema.String),
    deleted: Schema.optionalKey(Schema.Array(Schema.String)),
    context: Schema.optionalKey(Schema.String),
    refs: Schema.Array(Schema.NonEmptyString),
    text: Schema.optionalKey(Schema.String),
    location: Schema.optionalKey(Location),
    items: Schema.optionalKey(Schema.Array(Schema.Unknown)),
    complete: Schema.Boolean,
    truncated: Schema.Boolean,
  }),
);
function contains(item: unknown, e: Evidence) {
  if (!Schema.is(displayed)(item) || !isDeepStrictEqual(item.location, e.location)) return false;
  const { line, column } = item.location;
  const raw = [];
  for (const [i, row] of item.text.split("\n").entries()) {
    const prefix = String(line + i) + (i === 0 && column > 1 ? ":" + column : "") + "|";
    if (!row.startsWith(prefix)) return false;
    raw.push(row.slice(prefix.length));
  }
  return hashBytes(new TextEncoder().encode(raw.join("\n"))) === e.excerpt;
}
function shown(value: typeof envelope.Type, e: Evidence) {
  if (e.kind === "probe") return !!e.receipt && value.refs.includes(e.receipt);
  if (e.kind === "search" && (!value.complete || value.truncated)) return false;
  return (
    value.refs.includes(e.id) &&
    (contains(value, e) || value.items?.some((item) => contains(item, e)))
  );
}
const verifyDelivery = Effect.fnUntraced(function* (
  delivery: Delivery,
  data: Uint8Array,
  evidence: readonly Evidence[],
) {
  if (data.length > 16384 || hashBytes(data) !== delivery.text)
    return yield* problem("Invalid model text");
  const value = yield* Schema.decodeUnknownEffect(envelope)(new TextDecoder().decode(data)).pipe(
    Effect.mapError(failure),
  );
  if (!evidence.every((e) => shown(value, e))) return yield* problem("Missing displayed excerpt");
  if (!isDeepStrictEqual(value.refs, delivery.refs))
    return yield* problem("Undelivered references");
  return value;
});
function matchesStandard(
  value: typeof envelope.Type,
  expected: NonNullable<Effect.Success<ReturnType<typeof standardEvidence>>>,
) {
  const matches = (item: unknown) =>
    Schema.is(Schema.Json)(item) && isDeepStrictEqual(item, expected);
  if (value.standards?.some(matches)) return true;
  const { standard, adoption, requirement, triggers, deleted, context } = value;
  return (
    standard === expected.standard &&
    requirement === expected.requirement &&
    triggers === expected.triggers &&
    context === expected.context &&
    isDeepStrictEqual(adoption ?? [], expected.adoption) &&
    isDeepStrictEqual(deleted ?? [], expected.deleted)
  );
}

function proposed(cmd: Command) {
  if (cmd.kind === "report") return cmd.decisions;
  return "decide" in cmd ? cmd.decide : [];
}
const validateAnchors = Effect.fnUntraced(function* (doc: ChecklistDoc, op: Op, get: Get) {
  const decisions = proposed(op.command);
  if (!decisions.some((d) => d.defects.length)) return;
  const batch =
    op.actor === "worker" && doc.batches.some((b) => b.task === op.task && b.proposal === null);
  const shared = (e: Evidence) =>
    batch && e.conversation === op.conversation && e.task === op.task && !e.origin;
  const evidence = Map.groupBy(doc.evidence, (e) => e.excerpt);
  const sources = { sources: new Map<Digest, Source>(), bytes: 0 };
  for (const d of decisions)
    for (const defect of d.defects) {
      const digest = hashBytes(new TextEncoder().encode(defect.anchor));
      const candidates = evidence.get(digest) ?? [];
      const cited = candidates.find(
        (e) => d.refs.includes(e.id) && (e.claim === d.part.claim || shared(e)),
      );
      if (!cited || !defect.location) return yield* problem("Invalid anchor");
      const source = yield* sourceFor(sources, cited.source, get);
      if (!source.span(defect.location, defect.anchor)) return yield* problem("Invalid anchor");
    }
});
