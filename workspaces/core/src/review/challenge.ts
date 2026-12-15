import { Effect } from "effect";
import { decode, type ReviewError, invalid } from "./errors.ts";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import type { Investigation } from "./boundary.ts";
import {
  assigned,
  Assessment,
  findings,
  occurrence,
  type Assignment,
  type Proposal,
  type Unverified,
} from "./submit.ts";

export type IndependentAssessment =
  | (Omit<Proposal, "outcome"> & { status: "confirmed" })
  | { id: Proposal["id"]; status: "refuted" | "disputed"; reason: string };

export type Confirmed = Omit<Proposal, "outcome"> & {
  outcome: "violated";
  challenge: E.SemanticChallenge;
  gap: string | null;
};

const independent = Effect.fnUntraced(function* (
  raw: unknown,
  assignment: Assignment,
  investigation: Investigation,
): Effect.fn.Return<IndependentAssessment, ReviewError> {
  const data = yield* decode(Assessment, raw);
  const status = data.outcome;
  if ("reason" in data) {
    if (data.outcome !== "refuted" && data.outcome !== "disputed")
      return yield* invalid("Invalid challenge outcome");
    const id = yield* assigned(data.id, assignment, investigation);
    return { id, status: data.outcome, reason: data.reason };
  }
  if (status !== "confirmed") return yield* invalid("Invalid challenge outcome");
  const evidence = yield* findings(data, assignment, investigation);
  if (!evidence.failures.length) return yield* invalid("Missing independent defect");
  return { ...evidence, status };
});

export const validateChallenge = Effect.fnUntraced(function* (
  raw: unknown,
  assignment: Assignment,
  investigation: Investigation,
): Effect.fn.Return<IndependentAssessment, ReviewError> {
  const result = yield* independent(raw, assignment, investigation);
  yield* investigation.respond(result);
  return result;
});

export const resolveChallenge = Effect.fnUntraced(function* (
  proposal: Proposal,
  assessment: IndependentAssessment,
): Effect.fn.Return<Confirmed | Unverified, ReviewError> {
  const { id } = proposal;
  if (assessment.id !== id) return yield* invalid("Wrong challenge obligation");
  if (assessment.status !== "confirmed") {
    return {
      id,
      outcome: "unverified",
      reason: assessment.status + ": " + assessment.reason,
    };
  }

  const independent = new Map(assessment.failures.map((d) => [occurrence(d), d]));
  const failures: C.Defect[] = [];
  const defects: C.Defect[] = [];
  for (const failure of proposal.failures) {
    const match = independent.get(occurrence(failure));
    if (!match || assessment.side !== proposal.side) continue;
    failures.push(failure);
    defects.push(match);
  }
  if (!failures.length)
    return { id, outcome: "unverified", reason: "Independent review found no matching defect" };
  const { status, model, summary, citations } = assessment;
  const gap =
    failures.length === proposal.failures.length && failures.length === assessment.failures.length
      ? null
      : "Independent review confirmed only part of the findings";
  return {
    ...proposal,
    outcome: "violated",
    failures,
    gap,
    challenge: { status, challengerModel: model, summary, citations, defects },
  };
});
