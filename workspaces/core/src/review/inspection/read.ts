import { Effect, Schema } from "effect";
import {
  changes,
  problem,
  decode,
  standardEvidence,
  type Claim,
  SearchSpec,
} from "../../check/index.ts";
import { readProbe, allowed } from "./probe.ts";
import { semanticStandard, type PlanClaim, type Side, type View } from "../../contracts/index.ts";
import { query } from "./graph.ts";
import { contents, search } from "./search-index.ts";
import { commit, evidenceId, publish } from "./deliver-result.ts";
import { consult } from "./nested-selection.ts";
import { logical, prepareConsultation, type Parent, type Piece, type Query } from "./results.ts";
import { coverage, lines, numbered, selectLines } from "../journal/ranges.ts";
import { handle, required, resolve, subjects, defaultSide } from "../journal/handles.ts";
import { deliveryLimit, envelope, Policy, Read, Search, type Call } from "../journal/protocol.ts";
import { redact } from "../journal/review-errors.ts";
import { policies } from "./excerpts.ts";
type Lines = Extract<typeof Read.Type, { kind: "file" | "policy" }>;
type Input =
  | Exclude<typeof Read.Type, { kind: "probe" | "subjects" }>
  | ({ kind: "search" } & typeof Search.Type);
function defaultPolicy(view: View, rule: PlanClaim, side: Side) {
  if (semanticStandard(rule)) return "tenet.toml";
  if (rule.binding.kind === "semantic" && rule.binding.equivalence)
    return rule.binding.equivalence.policies.find((p) => p.side === side)?.path;
  const policy = view.policy.contracts.find(
    (x) => x.id === rule.row || x.clauses.some((q) => q.id === rule.clause),
  );
  return policy?.path ?? rule.policyPaths[0];
}
function pathFor(view: View, rule: PlanClaim | undefined, side: Side, input: Lines) {
  if (!rule) return null;
  const path = input.path ?? defaultPolicy(view, rule, side);
  if (!path || (input.kind === "policy" && !rule.policyPaths.includes(path))) return null;
  return path;
}
const policyDetails = Effect.fnUntraced(function* (
  c: Call,
  claim: Claim,
  side: Side,
  path: string,
) {
  const rule = c.job.plan.claims.find((x) => x.id === claim.id);
  const view = c.job.project[side];
  const selected = view.policy.contracts.find((x) => x.path === path);
  const clause = selected?.clauses.find((x) => x.id === claim.clause);
  return {
    required: required(c.job, claim),
    ...(rule && path === "tenet.toml" ? yield* standardEvidence(c.job.project, rule, side) : {}),
    parents: clause?.parents,
    range: clause?.range,
    shared: selected?.shared,
    policyPaths: rule && !semanticStandard(rule) ? rule.policyPaths : undefined,
  };
});
const readSubjects = Effect.fnUntraced(function* (c: Call, claim: Claim, cursor = 0) {
  const assigned = c.batch?.parts.filter((p) => p.claim === claim.id);
  const sets = assigned?.map((p) => p.subjects) ?? [claim.subjects];
  const members = sets.flatMap((id) => subjects(c.job, id));
  const rule = c.job.plan.claims.find((r) => r.id === claim.id);
  const value = yield* logical({
    items: members,
    claim: handle(c.job.plan.claims, claim.id),
    quantifier: rule?.quantifier,
    total: members.length,
  });
  const request = { claim: claim.id, cursor };
  return yield* publish(
    c,
    {
      kind: "subjects",
      side: defaultSide(claim, "subjects"),
      source: claim.subjects,
      claims: [claim],
      request,
    },
    value,
    cursor,
  );
});
function selectedClaim(c: Call, ref: string) {
  const rule = resolve(c.job.plan.claims, ref);
  return rule && allowed(c, rule.id);
}
const file = Effect.fnUntraced(function* (c: Call, claim: Claim, side: Side, input: Lines) {
  const view = c.job.project[side];
  const path = pathFor(
    view,
    c.job.plan.claims.find((x) => x.id === claim.id),
    side,
    input,
  );
  if (!path) return yield* problem("Select a bound policy path");
  const source = view.snapshot.projectedFile(path)?.hash;
  const raw = yield* contents(view.snapshot, path);
  const query: Query = {
    kind: input.kind,
    side,
    path,
    claims: [claim],
    source: source ?? view.snapshot.id,
    request: input,
  };
  if (!source || raw === null)
    return { query, result: yield* logical({ path }, ["Frozen text unavailable"]) };
  const { ranges, gaps } = selectLines(
    lines(raw),
    path,
    source,
    input.startLine ?? 1,
    input.endLine ?? Infinity,
  );
  const data = {
    path,
    claim: handle(c.job.plan.claims, claim.id),
    ...(input.kind === "policy" ? yield* policyDetails(c, claim, side, path) : {}),
  };
  return { query, result: yield* logical(data, gaps, ranges) };
});
function prior(c: Call, input: Input) {
  return input.kind === "diff" && input.from === "previous" ? c.job.previous : null;
}
const searchSpec = Effect.fnUntraced(function* (input: typeof Search.Type) {
  const { terms, ...single } = input;
  const [term, ...alternatives] = terms ?? [single.term];
  if (!term || [term, ...alternatives].some((t) => redact(t) !== t))
    return yield* problem("Sensitive pattern");
  const request = { ...single, term, ...(alternatives.length ? { alternatives } : {}) };
  const spec = yield* Schema.decodeUnknownEffect(SearchSpec)(request).pipe(
    Effect.mapError(() => problem("Invalid search")),
  );
  return spec;
});
const inspect = Effect.fnUntraced(function* (c: Call, input: Input) {
  const claim = selectedClaim(c, input.claim);
  if (!claim) return yield* problem("Outside active assignment");
  const side = input.side ?? defaultSide(claim, input.kind);
  if (input.kind === "file" || input.kind === "policy") return yield* file(c, claim, side, input);
  const view = c.job.project[side];
  const common: Query = {
    kind: input.kind,
    side,
    claims: [claim],
    source: view.snapshot.id,
    request: input,
  };
  const data = { claim: handle(c.job.plan.claims, claim.id) };
  if (input.kind === "search") {
    const spec = yield* searchSpec(input);
    const { ranges, gaps, items } = yield* search(c.job, spec);
    const result = yield* logical({ ...data, items }, gaps, ranges);
    return { query: { ...common, search: spec }, result };
  }
  if (input.kind === "graph") {
    const { items, gaps } = yield* query(view, input.op, input.input);
    return { query: common, result: yield* logical({ ...data, items }, gaps) };
  }
  const info = yield* changes(c.job, input.from === "previous", input.path);
  const previous = prior(c, input);
  const dependency = "dependency" in info ? info.dependency : {};
  const details = previous
    ? { ...common, history: { run: previous.report.run, manifest: previous.manifest } }
    : common;
  return {
    query: { ...details, ...dependency },
    result: yield* logical({ ...data, items: info.items }, info.gaps),
  };
});
export const consultFrozen = Effect.fnUntraced(function* ({
  call: c,
  query: input,
  parent,
}: {
  call: Call;
  query: Input;
  parent: Parent;
}) {
  if (input.kind !== "file" && input.kind !== "graph" && input.kind !== "search")
    return yield* problem("Not available in scripts");
  const { query, result } = yield* inspect(c, input);
  return yield* consult(c, query, result, parent);
});
type PolicyInput = typeof Policy.Type;
function filtered(input: PolicyInput) {
  return input.path || input.side || input.startLine || input.endLine;
}
const request = Effect.fnUntraced(function* (name: string, raw: unknown) {
  if (name === "search") return { kind: "search" as const, ...(yield* decode(Search, raw)) };
  if (name === "policy") return { kind: "policy" as const, ...(yield* decode(Policy, raw)) };
  return yield* decode(Read, raw);
});
export const read = Effect.fn("tenet.review.read")(function* (c: Call, name: string, raw: unknown) {
  const input = yield* request(name, raw);
  if (input.kind === "policy" && input.all) return yield* policyBatch(c, input);
  if (input.kind === "subjects" || input.kind === "probe") {
    const claim = selectedClaim(c, input.claim);
    if (!claim) return yield* problem("Outside active assignment");
    if (input.kind === "subjects") return yield* readSubjects(c, claim, input.cursor);
    return yield* readProbe(c, claim, input.input, input.cursor);
  }
  const { query, result } = yield* inspect(c, input);
  return yield* publish(c, query, result, input.cursor);
});

type PolicyDoc = { side: Side; path: string };
const policyDocument = Effect.fnUntraced(function* (
  c: Call,
  claim: Claim,
  doc: PolicyDoc,
  index: number,
) {
  const { side, path } = doc;
  const request = {
    kind: "policy" as const,
    claim: handle(c.job.plan.claims, claim.id),
    side,
    path,
  };
  const { query, result } = yield* file(c, claim, side, request);
  const range = result.ranges[0];
  const metadata = path === "tenet.toml" ? result.data : {};
  if (result.gaps.length || !range?.text.trim())
    return { query, result, issue: "Unavailable" } as const;
  if (range.text.length > deliveryLimit) return { query, result, issue: "Oversized" } as const;
  const ref = evidenceId(c, index);
  const item = { side, path, ref, location: range.location, text: numbered(range) };
  return { query, result, range, item, metadata };
});

const policyTargets = Effect.fnUntraced(function* (c: Call, input: PolicyInput) {
  const rule = resolve(c.job.plan.claims, input.claim);
  const claim = rule && allowed(c, rule.id);
  if (!rule || !claim) return yield* problem("Outside active assignment");
  if (filtered(input)) return yield* problem("For all:true omit side, path and line filters");
  return { claim, docs: policies(rule), at: input.cursor ?? 0 };
});
function pageStatus(at: number, end: number, total: number, gaps: string[]) {
  const next = end < total ? end : null;
  const complete = next === null && !at && !gaps.length;
  return { gaps, next, complete, truncated: next !== null };
}
const policyBatch = Effect.fnUntraced(function* (c: Call, input: PolicyInput) {
  const { claim, docs, at } = yield* policyTargets(c, input);
  const items = [];
  const pieces: Piece[] = [];
  const refs: string[] = [];
  const consultations = [];
  const gaps: string[] = [];
  let header: object = { claim: input.claim };
  for (const doc of docs.slice(at, at + 16)) {
    const entry = yield* policyDocument(c, claim, doc, pieces.length);
    const { query, result } = entry;
    if (!entry.issue) {
      const { item, range, metadata } = entry;
      const candidate = { ...header, ...metadata };
      const status = pageStatus(at, at + items.length + 1, docs.length, gaps);
      const data = { ...candidate, items: [...items, item], ...status };
      if (Buffer.byteLength(envelope(data, [...refs, item.ref])) <= deliveryLimit) {
        header = candidate;
        const consultation = yield* prepareConsultation(c, query, result);
        consultations.push(consultation);
        pieces.push({ range, coverage: coverage(range, 0, range.text.length), consultation });
        items.push(item);
        refs.push(item.ref);
        continue;
      }
    }
    if (items.length) break;
    const issue = entry.issue ?? "Oversized";
    gaps.push(issue + " policy. Read " + doc.side + " " + doc.path + " separately.");
    consultations.push(yield* prepareConsultation(c, query, result));
    break;
  }
  const first = consultations[0];
  if (!first) return yield* problem("No policies at this cursor");
  const status = pageStatus(at, at + consultations.length, docs.length, gaps);
  const data = { ...header, items, ...status };
  return yield* commit(c, first, { data, pieces }, input, "policy", { consultations });
});
