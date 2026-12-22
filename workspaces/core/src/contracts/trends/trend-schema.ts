import { Schema as S, Struct } from "effect";
import { Digest } from "../../snapshot/index.ts";
import { Relative, Text } from "../policy/policy-values.ts";

const ratio = S.NullOr(S.Finite);
const Churn = S.Struct({
  start: S.Natural,
  end: S.Natural,
  net: S.Int,
  added: S.Natural,
  deleted: S.Natural,
  transfersIn: S.optionalKey(S.Natural),
  transfersOut: S.optionalKey(S.Natural),
  growth: ratio,
});
function groups<T extends S.Top>(churn: T) {
  return { production: churn, test: churn, fixture: churn, snapshot: churn, story: churn };
}
const Trend = S.Struct({
  commits: S.Natural,
  ...groups(Churn),
  gaps: S.Array(S.String),
  filesAdded: S.Natural,
  filesRemoved: S.Natural,
  deletionRate: ratio,
  consolidationRatio: ratio,
  growthLead: ratio,
  reconciliationComplete: S.optionalKey(S.Boolean),
});
const suiteLines = S.Struct({
  added: S.Natural,
  deleted: S.Natural,
  transfersIn: S.Natural,
  transfersOut: S.Natural,
}).annotate({ identifier: "SuiteLines" });
const SuiteContributor = S.Struct({
  suite: Text,
  owner: S.NullOr(Text),
  paths: S.Array(Relative).check(S.isMaxLength(3), S.isUnique()),
  filesAdded: S.Natural,
  filesRemoved: S.Natural,
  filesRenamed: S.Natural,
  test: suiteLines,
  fixture: suiteLines,
  snapshot: suiteLines,
});
export const TestTrends = S.Struct({
  drilldown: S.optionalKey(
    S.Struct({
      window: S.Literals(["current", "recent", "trailing"]),
      suites: S.Array(SuiteContributor).check(S.isMaxLength(3)),
    }),
  ),
  current: S.NullOr(Trend),
  recent: S.NullOr(Trend),
  trailing: S.NullOr(Trend),
  partial: S.Boolean,
  captureComplete: S.optionalKey(S.Boolean),
  classificationComplete: S.optionalKey(S.Boolean),
  reconciliationComplete: S.optionalKey(S.Boolean),
  gaps: S.Array(S.String),
  warning: S.NullOr(S.String),
});
export type TestTrends = typeof TestTrends.Type;

const measured = S.Struct({ ...Churn.fields, ...suiteLines.fields });
const Contributor = S.Struct(Struct.omit(SuiteContributor.fields, ["owner"]));
const Window = S.Struct({
  trend: S.Struct({ ...Trend.fields, ...groups(measured), reconciliationComplete: S.Boolean }),
  suites: S.Array(Contributor).check(S.isMaxLength(3)),
}).check(S.makeFilter(({ trend }) => trend.reconciliationComplete));
const Windows = S.Struct({ recent: Window, trailing: Window, history: Digest });
export const CachedWindows = S.fromJsonString(S.Struct({ windows: Windows, seal: Digest }));

export type Windows = typeof Windows.Type;
