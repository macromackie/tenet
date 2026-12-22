import type { UsageState } from "@earendil-works/pi-durable";
import { emptySpend, type CheckReport } from "../../check/index.ts";
import { tokens, type Ledger } from "./ledger.ts";
import type { ReviewOptions } from "./review-options.ts";
import { framing, type Estimate } from "./estimate.ts";

type Bucket = { usd: number; tokens: number };

function bucketFor(buckets: Map<string, Bucket>, key: string) {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { usd: 0, tokens: 0 };
    buckets.set(key, bucket);
  }
  return bucket;
}

export function charges(book: Ledger, usage?: UsageState): Required<CheckReport["spend"]> {
  const total = { ...emptySpend, actualTokens: 0, actualUsd: 0, reservedTokens: 0, reservedUsd: 0 };
  total.compactions = book.compactions;
  const buckets = new Map<string, Bucket>();
  for (const record of Object.values(book.requests)) {
    total.requests++;
    total.reservedTokens += record.reservation.input + record.reservation.output;
    total.reservedUsd += record.reservation.usd;
    if (record.retryOf) total.retries++;
    if (!record.actual) {
      total.uncertainTokens += record.reservation.input + record.reservation.output;
      total.uncertainUsd += record.reservation.usd;
    } else {
      const b = bucketFor(buckets, record.bucket);
      b.tokens += tokens(record.actual);
      b.usd += record.actual.usd;
    }
  }
  if (usage)
    for (const kind of ["models", "tools"] as const) {
      for (const [key, value] of Object.entries(usage[kind])) {
        const b = bucketFor(buckets, kind + "/" + key);
        b.tokens = Math.max(b.tokens, tokens(value));
        b.usd = Math.max(b.usd, value.cost.total);
      }
    }
  for (const b of buckets.values()) {
    total.tokens += b.tokens;
    total.usd += b.usd;
  }
  total.actualTokens = total.tokens;
  total.actualUsd = Number(total.usd.toPrecision(15));
  total.reservedUsd = Number(total.reservedUsd.toPrecision(15));
  total.tokens += total.uncertainTokens;
  total.usd = Number((total.usd + total.uncertainUsd).toPrecision(15));
  return total;
}
function price(e: Estimate, input: number) {
  return (input * e.inputRate + e.output * e.outputRate) / 1e6;
}
// Keep two independent batches and the challenge reserve available.
export function semanticSpawns(limit: number) {
  return 2 + Math.ceil(limit / 8);
}
export function headroom(role: string, root: Estimate, challenge: Estimate, verification = false) {
  if (role !== "worker" && role !== "rubric") return { calls: 0, tokens: 0, usd: 0 };
  // A finish accepting decision IDs needs less output than a full investigation.
  const finalInput = root.input + 512;
  const finish = { ...root, output: Math.min(root.output, 1024) };
  const reserve = { calls: 1, tokens: finalInput + finish.output, usd: price(finish, finalInput) };
  if (!verification) {
    reserve.calls += 3;
    reserve.tokens += challenge.input + challenge.output;
    reserve.usd += price(challenge, challenge.input);
  }
  if (role === "rubric") {
    reserve.calls += 2;
    reserve.tokens += root.input + root.output + challenge.input + challenge.output;
    reserve.usd += price(root, root.input) + price(challenge, challenge.input);
  }
  return reserve;
}
export function allowance(
  limits: ReviewOptions["limits"],
  total: CheckReport["spend"],
  estimate: Estimate,
  reserve: ReturnType<typeof headroom>,
) {
  if (total.requests + reserve.calls >= limits.maxCalls || limits.maxUsd <= total.usd) return null;
  const { output, inputRate, outputRate } = estimate;
  const room = limits.maxTokens - total.tokens - reserve.tokens;
  const dollars = (limits.maxUsd - total.usd - reserve.usd) * 1e6;
  const near =
    room < estimate.conservative + output ||
    dollars < estimate.conservative * inputRate + output * outputRate;
  const input = near ? Math.max(estimate.input, estimate.conservative) : estimate.input;
  const remaining = dollars - input * inputRate;
  const cap = room - input;
  const maxTokens = Math.floor(Math.min(output, cap, outputRate ? remaining / outputRate : output));
  if (maxTokens < 1 || remaining < 0 || !Number.isFinite(maxTokens)) return null;
  return {
    maxTokens,
    input,
    usd: (input * inputRate + maxTokens * outputRate) / 1e6,
  };
}

export function adjust(book: Ledger, bucket: string, estimate: Estimate) {
  let factor = 1.15;
  for (const r of Object.values(book.requests)) {
    if (!r.actual || r.bucket !== bucket) continue;
    const { measured, trailing, input } = r.reservation;
    const actual = r.actual.input + r.actual.cacheRead + r.actual.cacheWrite;
    if (actual > input && trailing)
      factor = Math.max(factor, ((actual - measured) / trailing) * 1.15);
  }
  return {
    ...estimate,
    input: Math.max(
      estimate.input,
      Math.min(
        estimate.conservative,
        estimate.measured + Math.ceil(estimate.trailing * factor) + framing,
      ),
    ),
  };
}
