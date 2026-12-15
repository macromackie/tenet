import { Effect, Schema } from "effect";
import { decode, type ReviewError, invalid } from "./errors.ts";
import * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import type { Investigation } from "./boundary.ts";
import { verifyCitations, verifyDefect } from "./citations.ts";

type Id = C.Obligation["id"];
export type Assignment = { items: readonly C.Obligation[]; model: string };
export type Unverified = { id: Id; outcome: "unverified"; reason: string };
type Supported = {
  id: Id;
  side: Investigation["side"];
  model: string;
  summary: string;
  citations: readonly E.SemanticCitation[];
};
export type Clearance = Supported & { outcome: "holds" };
export type Proposal = Supported & { outcome: "proposed"; failures: readonly C.Defect[] };
export type Submission = Clearance | Proposal | Unverified;

export const Text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(4096),
  Schema.makeFilter((s) => s.trim().length > 0),
);
const id = C.Obligation.fields.id;
function withinLimits(record: Record<string, unknown>) {
  return Object.values(record).every((value) => {
    if (typeof value === "number") return value <= 2147483647;
    return typeof value !== "string" || value.length <= 4096;
  });
}
export const Findings = Schema.Struct({
  id,
  outcome: Schema.Literals(["holds", "violated", "confirmed"]),
  summary: Text,
  citations: Schema.Array(E.CitationSpan.check(Schema.makeFilter(withinLimits))).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(16),
  ),
  defects: Schema.Array(E.Defect.check(Schema.makeFilter(withinLimits))).check(
    Schema.isMaxLength(16),
  ),
});
const Explanation = Schema.Struct({
  id,
  outcome: Schema.Literals(["unverified", "refuted", "disputed"]),
  reason: Text,
});
export const Assessment = Schema.Union([Findings, Explanation]);

export const assigned = Effect.fnUntraced(function* (
  id: string,
  assignment: Assignment,
  investigation: Investigation,
) {
  const item = assignment.items.find((o) => o.id === id);
  if (!item || item.binding.kind !== "semantic" || item !== investigation.item)
    return yield* invalid("Outside active semantic assignment");
  return item.id;
});

export function occurrence({ path, line, column, anchor, code }: C.Defect) {
  return E.semanticDigest({ path, line, column, anchor, code });
}

export const findings = Effect.fnUntraced(function* (
  data: typeof Findings.Type,
  assignment: Assignment,
  investigation: Investigation,
) {
  const id = yield* assigned(data.id, assignment, investigation);
  const model = yield* decode(Text, assignment.model);
  const { summary, defects: failures } = data;
  const citations = yield* verifyCitations(data.citations, investigation);
  const evidence: E.SemanticCitation[] = [];
  const seen = new Set<Id>();
  for (const failure of failures) {
    const key = occurrence(failure);
    if (seen.has(key)) return yield* invalid("Duplicate defect");
    seen.add(key);
    evidence.push(...(yield* verifyDefect(failure, citations, investigation)));
  }
  return {
    id,
    side: investigation.side,
    model,
    summary,
    citations: [...citations, ...evidence],
    failures,
  };
});

const assess = Effect.fnUntraced(function* (
  raw: unknown,
  assignment: Assignment,
  investigation: Investigation,
): Effect.fn.Return<Submission, ReviewError> {
  const data = yield* decode(Assessment, raw);
  if ("reason" in data) {
    if (data.outcome !== "unverified") return yield* invalid("Invalid review outcome");
    const id = yield* assigned(data.id, assignment, investigation);
    return { id, outcome: data.outcome, reason: data.reason };
  }
  const { failures, ...support } = yield* findings(data, assignment, investigation);
  if (data.outcome === "holds" && !failures.length && !investigation.gaps.size)
    return { ...support, outcome: "holds" };
  if (data.outcome === "violated" && failures.length)
    return { ...support, outcome: "proposed", failures };
  return yield* invalid("Unsupported semantic outcome");
});

export const validateSubmission = Effect.fnUntraced(function* (
  raw: unknown,
  assignment: Assignment,
  investigation: Investigation,
): Effect.fn.Return<Submission, ReviewError> {
  const result = yield* assess(raw, assignment, investigation);
  yield* investigation.submit(result);
  return result;
});
