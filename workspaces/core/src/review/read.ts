import { Effect, Schema } from "effect";
import {
  changes,
  problem,
  decode,
  standardEvidence,
  type Claim,
  SearchSpec,
} from "../check/index.ts";
import { readProbe, allowed } from "./probe.ts";
import { semanticStandard, type PlanClaim, type Side, type View } from "../contracts/index.ts";
import type { Call } from "./document.ts";
import { query } from "./graph.ts";
import { contents, search } from "./search-index.ts";
import { consult, publish } from "./delivery.ts";
import { logical, type Parent, type Query } from "./results.ts";
import { lines, selectLines } from "./ranges.ts";
import { handle, required, resolve, subjects, defaultSide } from "./handles.ts";
import { Read, Search } from "./protocol.ts";
import { redact } from "./errors.ts";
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
    const spec = yield* Schema.decodeUnknownEffect(SearchSpec)(input).pipe(
      Effect.mapError(() => problem("Invalid search")),
    );
    if (redact(spec.term) !== spec.term) return yield* problem("Sensitive pattern");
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
export const read = Effect.fn("tenet.review.read")(function* (c: Call, name: string, raw: unknown) {
  const input =
    name === "search"
      ? { kind: "search" as const, ...(yield* decode(Search, raw)) }
      : yield* decode(Read, raw);
  if (input.kind === "subjects" || input.kind === "probe") {
    const claim = selectedClaim(c, input.claim);
    if (!claim) return yield* problem("Outside active assignment");
    if (input.kind === "subjects") return yield* readSubjects(c, claim, input.cursor);
    return yield* readProbe(c, claim, input.input, input.cursor);
  }
  const { query, result } = yield* inspect(c, input);
  return yield* publish(c, query, result, input.cursor);
});
