import { Effect, Schema as S } from "effect";
import { captureHistory, type ChangeWindow } from "../snapshot/index.ts";
import type { Project } from "./project.ts";
import { testTrends } from "./trends.ts";

const ratio = S.NullOr(S.Finite);
const Churn = S.Struct({
  start: S.Natural,
  end: S.Natural,
  net: S.Int,
  added: S.Natural,
  deleted: S.Natural,
  growth: ratio,
});
const Trend = S.Struct({
  commits: S.Natural,
  production: Churn,
  test: Churn,
  fixture: Churn,
  snapshot: Churn,
  story: Churn,
  gaps: S.Array(S.String),
  filesAdded: S.Natural,
  filesRemoved: S.Natural,
  deletionRate: ratio,
  consolidationRatio: ratio,
  growthLead: ratio,
});
export const TestTrends = S.Struct({
  current: S.NullOr(Trend),
  recent: S.NullOr(Trend),
  trailing: S.NullOr(Trend),
  partial: S.Boolean,
  gaps: S.Array(S.String),
  warning: S.NullOr(S.String),
});
export type TestTrends = typeof TestTrends.Type;

export const trendReport = Effect.fn("tenet.contracts.trendReport")(function* (
  project: Project,
  window?: ChangeWindow,
): Effect.fn.Return<TestTrends> {
  const history = window ?? (yield* captureHistory(project.revision));
  return yield* testTrends(project, history).pipe(
    Effect.map((t) => ({ ...t, recent: t.recent ?? null, trailing: t.trailing ?? null })),
    Effect.catch(() =>
      Effect.succeed({
        current: null,
        recent: null,
        trailing: null,
        partial: true,
        warning: null,
        gaps: [...history.gaps, "Test history unavailable"],
      }),
    ),
  );
});
