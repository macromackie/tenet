import { Schema as S } from "effect";
import {
  defineDoc,
  AssistantEntry,
  CompactionEntry,
  type EntryRecord,
} from "@earendil-works/pi-durable";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import { redact } from "../journal/review-errors.ts";

const amount = S.Finite.check(S.isGreaterThanOrEqualTo(0));
const categories = {
  input: S.Natural,
  cacheRead: S.Natural,
  cacheWrite: S.Natural,
  output: S.Natural,
  totalTokens: S.Natural,
};
export const MeterUsage = S.Struct({ ...categories, cost: S.Struct({ total: amount }) });
export function tokens(value: {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
}) {
  return Math.max(
    value.totalTokens,
    value.input + value.output + value.cacheRead + value.cacheWrite,
  );
}
const Completion = S.Struct({ decisions: S.Natural, summaries: S.Natural });
export type Completion = typeof Completion.Type;
const Request = S.Struct({
  id: S.NonEmptyString,
  bucket: S.NonEmptyString,
  session: S.String,
  role: S.NonEmptyString,
  verification: S.optionalKey(S.Boolean),
  request: Digest,
  response: S.NullOr(Digest),
  retryOf: S.NullOr(S.String),
  started: S.Natural,
  ended: S.NullOr(S.Natural),
  reservation: S.Struct({
    input: S.Natural,
    output: S.Natural,
    usd: amount,
    measured: S.Natural,
    trailing: S.Natural,
  }),
  actual: S.NullOr(S.Struct({ ...categories, usd: amount })),
  status: S.Literals(["pending", "settled", "uncertain"]),
  entry: S.NullOr(S.Struct({ conversation: S.Natural, id: S.Natural })),
  turn: S.Boolean,
  completion: S.optionalKey(Completion),
});
export const Ledger = S.Struct({
  deadline: S.Natural,
  compactions: S.Natural,
  requests: S.Record(S.String, Request),
});
export type Ledger = typeof Ledger.Type;
export type Ticket = typeof Request.Type;
export function timings(book: Ledger) {
  return Object.values(book.requests).map(({ role, started, ended, entry, status }) => ({
    role,
    startedMs: started,
    endedMs: ended,
    conversation: entry?.conversation ?? null,
    entry: entry?.id ?? null,
    status,
  }));
}
export function validLedger(book: Ledger, deadline: number) {
  if (!S.is(Ledger)(book) || book.deadline !== deadline) return false;
  return Object.entries(book.requests).every(
    ([id, r]) => r.id === id && (r.status === "settled") === (r.actual !== null),
  );
}
export const ledger = defineDoc<Ledger>({
  kind: "tenet.budget",
  scope: "session",
  version: 3,
  initial: () => ({ deadline: 0, compactions: 0, requests: {} }),
  checkpointWhen: (...args) => args[2].deltasSinceBase >= 32,
});
export type Attempt = {
  bucket: string;
  session: string;
  request: Digest;
  role: string;
  verification?: boolean;
};
export function reservation(
  id: string,
  attempt: Attempt,
  started: number,
  estimate: { measured: number; trailing: number },
  offer: { input: number; maxTokens: number; usd: number },
  last: Pick<Ticket, "id" | "request"> | undefined,
): typeof Request.Type {
  const { measured, trailing } = estimate;
  return {
    ...attempt,
    id,
    started,
    retryOf: last?.request === attempt.request ? last.id : null,
    reservation: {
      input: offer.input,
      output: offer.maxTokens,
      usd: offer.usd,
      measured,
      trailing,
    },
    status: "pending",
    ended: null,
    actual: null,
    response: null,
    entry: null,
    turn: false,
  };
}

const parse = S.decodeUnknownSync(S.fromJsonString(S.Json));
export function digest(value: object) {
  const raw = JSON.stringify(value, (key, v: unknown) =>
    key === "thinking" || key === "thinkingSignature" ? undefined : v,
  );
  return fingerprint(parse(redact(raw)));
}

export function committed(rows: readonly EntryRecord[]) {
  const refs = new Map<string, { conversation: number; id: number }>();
  let compactions = 0;
  for (const row of rows) {
    if (CompactionEntry.is(row)) compactions++;
    if (!AssistantEntry.is(row)) continue;
    const m = row.model?.[0];
    if (m?.role === "assistant" && "tenetRequestId" in m && typeof m.tenetRequestId === "string")
      refs.set(m.tenetRequestId, { conversation: row.conversationId, id: row.id });
  }
  return { refs, compactions };
}
