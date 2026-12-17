import { Schema as S } from "effect";
import { SearchSpec } from "./search.ts";
import { Digest, Path } from "../snapshot/index.ts";
import { Cell, Side } from "../contracts/index.ts";
import { Diagnostic, Location } from "../tools/index.ts";
export const RunHandle = S.String.check(S.isPattern(/^R[1-9][0-9]*$/u));
export const FindingHandle = S.String.check(S.isPattern(/^F[1-9][0-9]*$/u));
export const State = S.Literals([
  "pending",
  "running",
  "pass",
  "fail",
  "inconclusive",
  "unchanged",
  "unaffected",
]);
export type State = typeof State.Type;

export const Gap = S.Struct({
  claim: S.NullOr(Digest),
  code: S.NonEmptyString,
  reason: S.NonEmptyString,
  retry: S.NonEmptyString,
  probe: S.optionalKey(S.Struct({ adapter: S.NonEmptyString, receipt: Digest })),
});
export type Gap = typeof Gap.Type;

export const Why = S.Struct({
  kind: S.NonEmptyString,
  key: S.NonEmptyString,
  before: S.NullOr(Digest),
  after: S.NullOr(Digest),
  detail: S.NonEmptyString,
});
export type Why = typeof Why.Type;

export const Origin = S.Struct({
  run: RunHandle,
  claim: Digest,
  manifest: Digest,
  evidence: S.Array(S.NonEmptyString),
});
export type Origin = typeof Origin.Type;

export const Part = S.Struct({
  claim: Digest,
  subjects: Digest,
  version: S.Natural,
  attempt: S.Natural,
});
export type Part = typeof Part.Type;

export const Evidence = S.Struct({
  id: S.NonEmptyString,
  kind: S.Literals(["policy", "file", "graph", "diff", "search", "probe", "comparison"]),
  claim: Digest,
  cell: Cell,
  side: Side,
  source: Digest,
  location: S.NullOr(Location),
  excerpt: Digest,
  conversation: S.NullOr(S.Natural),
  task: S.NullOr(S.Natural),
  call: S.NullOr(S.NonEmptyString),
  receipt: S.NullOr(Digest),
  consultation: S.optionalKey(Digest),
  attempt: S.optionalKey(S.Natural),
  range: S.optionalKey(
    S.Struct({
      start: S.Natural,
      end: S.Natural,
      total: S.Natural,
      key: Digest,
      startByte: S.Natural,
      endByte: S.Natural,
    }),
  ),
  search: S.optionalKey(
    S.Struct({
      term: S.NonEmptyString,
      scope: S.NullOr(Path),
      matches: S.Array(Path),
      spec: S.optionalKey(SearchSpec),
      match: S.optionalKey(Location),
    }),
  ),
  parent: S.optionalKey(S.NonEmptyString),
  truncated: S.Boolean,
  origin: S.NullOr(Origin),
});
export type Evidence = typeof Evidence.Type;

export const Decision = S.Struct({
  id: S.NonEmptyString,
  part: Part,
  outcome: S.Literals([
    "pass",
    "proposeFailure",
    "inconclusive",
    "confirmed",
    "refuted",
    "disputed",
  ]),
  reason: S.NonEmptyString,
  counterexample: S.NullOr(S.NonEmptyString),
  refs: S.Array(S.NonEmptyString),
  receipts: S.Array(Digest),
  defects: S.Array(Diagnostic),
  worker: S.NonEmptyString,
  proposal: S.NullOr(S.NonEmptyString),
});
export type Decision = typeof Decision.Type;

const position = S.Natural.check(S.isGreaterThan(0));
const Locus = S.Union([
  S.Struct({ path: Path, line: position, endLine: position, subject: S.String }),
  S.Struct({ path: S.Null, subject: S.String }),
]);
export const Proposal = S.Struct({
  id: S.NonEmptyString,
  claim: Digest,
  decision: S.NonEmptyString,
  occurrence: Digest,
  locus: S.optionalKey(Locus),
  primary: S.Array(S.NonEmptyString),
  status: S.Literals(["open", "confirmed", "refuted", "disputed"]),
  challenge: S.NullOr(S.NonEmptyString),
});
export type Proposal = typeof Proposal.Type;

export const Reply = S.Struct({
  ok: S.Boolean,
  version: S.Natural,
  changed: S.Array(S.NonEmptyString),
  ids: S.Array(S.NonEmptyString),
  outstanding: S.Array(Digest),
  errors: S.Array(S.NonEmptyString),
});
export type Reply = typeof Reply.Type;

export const OpRecord = S.Struct({ key: Digest, args: Digest, reply: Reply });
export type OpRecord = typeof OpRecord.Type;

const dollars = S.Finite.check(S.isGreaterThanOrEqualTo(0));
export const Spend = S.Struct({
  requests: S.Natural,
  retries: S.Natural,
  compactions: S.Natural,
  tokens: S.Natural,
  usd: dollars,
  // Retained totals include uncertain reservations. Missing breakdowns mean unknown, never zero.
  actualTokens: S.optionalKey(S.Natural),
  actualUsd: S.optionalKey(dollars),
  reservedTokens: S.optionalKey(S.Natural),
  reservedUsd: S.optionalKey(dollars),
  uncertainUsd: dollars,
  uncertainTokens: S.Natural,
});
export type Spend = typeof Spend.Type;

export const HistoryCitation = S.Struct({
  run: RunHandle,
  finding: S.NullOr(FindingHandle),
  worker: S.NullOr(S.NonEmptyString),
  conversation: S.NullOr(S.Natural),
  entry: S.NullOr(S.Natural),
  call: S.NullOr(S.NonEmptyString),
  location: S.NullOr(Location),
  artifact: S.NullOr(Digest),
});
export type HistoryCitation = typeof HistoryCitation.Type;
