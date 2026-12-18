import { Effect, Schema } from "effect";
import { fingerprint, hashBytes } from "../snapshot/index.ts";
import {
  semanticStandard,
  type Project,
  type PlanClaim,
  type ChecklistPlan,
} from "../contracts/index.ts";
import { Location } from "../tools/index.ts";
import { matcher, searchDomain } from "./search.ts";
import { problem, failure } from "./errors.ts";
import type { Evidence } from "./evidence.ts";
import type { ChecklistDoc } from "./types.ts";
import { standardEvidence } from "./curation.ts";
import { validateOp } from "./commands.ts";
function position(text: string, line: number, column: number) {
  let start = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf("\n", start);
    if (next < 0) return null;
    start = next + 1;
  }
  const index = start + column - 1;
  const end = text.indexOf("\n", start);
  if (index > (end < 0 ? text.length : end) || /[\uDC00-\uDFFF]/u.test(text.charAt(index)))
    return null;
  return index;
}
export function validateSpan(
  source: Uint8Array,
  loc: Location,
  anchor: string,
  startByte?: number,
  endByte?: number,
) {
  if (!Schema.is(Location)(loc) || !anchor.length) return false;
  const text = new TextDecoder("utf8", { ignoreBOM: true }).decode(source);
  if (hashBytes(new TextEncoder().encode(text)) !== hashBytes(source)) return false;
  const start = position(text, loc.line, loc.column),
    end = position(text, loc.endLine, loc.endColumn);
  if (start === null || end === null || text.slice(start, end) !== anchor) return false;
  return (
    (startByte === undefined || Buffer.byteLength(text.slice(0, start)) === startByte) &&
    (endByte === undefined || Buffer.byteLength(text.slice(0, end)) === endByte)
  );
}
function binding(e: Evidence, claim: PlanClaim, excerpt: Uint8Array) {
  return (
    e.claim === claim.id && e.cell === claim.cell && hashBytes(excerpt) === e.excerpt && !e.origin
  );
}
function permitted(claim: PlanClaim, e: Evidence) {
  return e.kind !== "policy" || !!(e.location && claim.policyPaths.includes(e.location.path));
}
const validateObservation = Effect.fn("tenet.check.observe")(function* (
  project: Project,
  claim: PlanClaim,
  e: Evidence,
  excerpt: Uint8Array,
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
  const raw = yield* view.snapshot.bytes(e.source).pipe(Effect.mapError(failure));
  const text = new TextDecoder("utf8", { ignoreBOM: true }).decode(excerpt);
  if (e.kind === "search") yield* verifyMatch(view, e, raw, e.location);
  if (!validRange(raw, e, e.location, text))
    return yield* problem("Invalid excerpt or UTF-16 span");
  return e;
});
function validRange(raw: Uint8Array, e: Evidence, loc: Location, text: string) {
  const r = e.range;
  if (r && (r.end - r.start !== text.length || r.end > r.total || r.end < r.total !== e.truncated))
    return false;
  return !!text.trim() && validateSpan(raw, loc, text, r?.startByte, r?.endByte);
}
function proposed(cmd: import("./commands.ts").Command) {
  const decisions =
    cmd.kind === "report"
      ? cmd.decisions
      : cmd.kind === "update" || cmd.kind === "finish"
        ? cmd.decide
        : [];
  return decisions;
}
export const validate = Effect.fn("tenet.check.validate")(function* (
  project: Project,
  plan: ChecklistPlan,
  doc: ChecklistDoc,
  raw: unknown,
  get: (digest: Evidence["excerpt"]) => Effect.Effect<Uint8Array, import("./errors.ts").CheckError>,
) {
  const op = yield* validateOp(raw);
  const cmd = op.command;
  if (cmd.kind === "observe") {
    const displayed = cmd.delivery
      ? yield* verifyDelivery(cmd.delivery, yield* get(cmd.delivery.text), cmd.evidence)
      : null;
    for (const e of cmd.evidence) {
      const rule = plan.claims.find((c) => c.id === e.claim);
      if (!rule) return yield* problem("Unknown claim");
      if (e.kind === "policy" && semanticStandard(rule))
        yield* verifyStandard(project, rule, e, displayed);
      yield* validateObservation(project, rule, e, yield* get(e.excerpt));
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

function inDomain(
  view: Project["head"],
  e: Evidence,
  loc: Location,
  spec: import("./search.ts").SearchSpec,
) {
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
  raw: Uint8Array,
  loc: Location,
) {
  const checked = query(e);
  if (!checked || !inDomain(view, e, loc, checked.spec))
    return yield* problem("Invalid search domain");
  const { spec, match } = checked;
  if (
    !context(loc, match, spec.context ?? 0) ||
    fingerprint(e.search?.matches ?? []) !== fingerprint([loc.path])
  )
    return yield* problem("Invalid context");
  const text = new TextDecoder("utf8", { ignoreBOM: true }).decode(raw);
  if (raw.length > 1048576 || !validHit(text, match, yield* matcher(spec)))
    return yield* problem("Unverified search match");
});
function validHit(text: string, match: Location, find: import("./search.ts").Matcher) {
  const start = position(text, match.line, match.column),
    end = position(text, match.endLine, match.endColumn);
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
  if (!Schema.is(displayed)(item) || fingerprint(item.location) !== fingerprint(e.location))
    return false;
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
  delivery: import("./consultations.ts").Delivery,
  data: Uint8Array,
  evidence: readonly Evidence[],
) {
  if (data.length > 16384 || hashBytes(data) !== delivery.text)
    return yield* problem("Invalid model text");
  const value = yield* Schema.decodeUnknownEffect(envelope)(new TextDecoder().decode(data)).pipe(
    Effect.mapError(failure),
  );
  if (!evidence.every((e) => shown(value, e))) return yield* problem("Missing displayed excerpt");
  if (fingerprint(value.refs) !== fingerprint(delivery.refs))
    return yield* problem("Undelivered references");
  return value;
});
function matchesStandard(
  value: typeof envelope.Type,
  expected: NonNullable<Effect.Success<ReturnType<typeof standardEvidence>>>,
) {
  if (
    value.standards?.some(
      (item) => Schema.is(Schema.Json)(item) && fingerprint(item) === fingerprint(expected),
    )
  )
    return true;
  const { standard, adoption, requirement, triggers, deleted, context } = value;
  return (
    standard === expected.standard &&
    requirement === expected.requirement &&
    triggers === expected.triggers &&
    context === expected.context &&
    fingerprint(adoption ?? []) === fingerprint(expected.adoption) &&
    fingerprint(deleted ?? []) === fingerprint(expected.deleted)
  );
}

const validateAnchors = Effect.fnUntraced(function* (
  doc: ChecklistDoc,
  op: import("./commands.ts").Op,
  get: (digest: Evidence["excerpt"]) => Effect.Effect<Uint8Array, import("./errors.ts").CheckError>,
) {
  const decisions = proposed(op.command);
  for (const d of decisions)
    for (const defect of d.defects) {
      const cited = doc.evidence.find(
        (e) =>
          d.refs.includes(e.id) &&
          (e.claim === d.part.claim ||
            (op.actor === "worker" &&
              doc.batches.some((b) => b.task === op.task && b.proposal === null) &&
              e.conversation === op.conversation &&
              e.task === op.task &&
              !e.origin)) &&
          e.excerpt === hashBytes(new TextEncoder().encode(defect.anchor)),
      );
      if (
        !cited ||
        !defect.location ||
        !validateSpan(yield* get(cited.source), defect.location, defect.anchor)
      )
        return yield* problem("Invalid anchor");
    }
});
