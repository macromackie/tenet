import { Schema as S } from "effect";
import { Digest } from "../snapshot/index.ts";
import { TestTrends } from "../contracts/index.ts";
import { Campaign } from "./campaigns.ts";
import { CriterionId } from "./assessment.ts";
import { RunHandle } from "./evidence.ts";
import { Score } from "./score.ts";

const Subject = S.Struct({ criterion: CriterionId, subject: S.NonEmptyString });
const vote = S.NullOr(S.Literals([0, 1]));
const Pair = S.Struct({ ...Subject.fields, before: vote, after: vote });
const Availability = S.Struct({
  available: S.Boolean,
  reason: S.NullOr(
    S.Literals([
      "no-prior-run",
      "incompatible-sampler",
      "incompatible-cohort",
      "unavailable-receipt",
      "no-decided-subjects",
      "no-matched-subjects",
    ]),
  ),
});
const Trend = S.Struct({
  available: S.optionalKey(Availability.fields.available),
  reason: S.optionalKey(Availability.fields.reason),
  run: RunHandle,
  seal: Digest,
  matched: S.Array(Pair),
  entrants: S.Array(Subject),
  departures: S.Array(Subject),
  unresolved: S.Array(Pair),
});
export const MaintenanceReport = S.Struct({
  receipt: Digest,
  samples: Digest,
  candidateCount: S.Natural,
  campaigns: S.Array(Campaign).check(S.isMaxLength(5)),
  score: Score,
  results: S.Array(S.Struct({ ...Subject.fields, value: vote, reason: S.NonEmptyString })).check(
    S.isMaxLength(8),
  ),
  trend: S.NullOr(Trend),
  trendAvailability: S.optionalKey(Availability),
  rankedCampaigns: S.optionalKey(S.Array(Campaign)),
  testTrends: TestTrends,
  gaps: S.Array(S.String),
});
export type MaintenanceReport = typeof MaintenanceReport.Type;
