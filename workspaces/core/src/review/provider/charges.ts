import type { UsageState } from "@earendil-works/pi-durable";
import type { CheckReport } from "../../check/index.ts";
import type { Completion, Ledger } from "./ledger.ts";
import type { ReviewOptions } from "./review-options.ts";
import { Accounting } from "./accounting.ts";
import { framing, rates, type Estimate } from "./estimate.ts";
import { deliveryLimit } from "../journal/protocol.ts";

export function charges(book: Ledger, usage?: UsageState) {
  return new Accounting(book).spend(book.compactions, usage);
}

// Keep two independent batches and the challenge reserve available.
export function semanticSpawns(limit: number) {
  return 2 + Math.ceil(limit / 8);
}

export const rootTurns = 24;
export const emptyReserve = { calls: 0, tokens: 0, usd: 0 };
type Capacity = typeof emptyReserve;

function protect(reserve: Capacity, estimate: Estimate, input: number, calls = 1) {
  // Future tool results can cross a pricing tier even if the current prompt cannot.
  const { inputRate, outputRate } = rates(estimate.cost);
  reserve.calls += calls;
  reserve.tokens += calls * (input + estimate.output);
  reserve.usd += (calls * (input * inputRate + estimate.output * outputRate)) / 1e6;
}

function completion(reserve: Capacity, root: Estimate, work: Completion, turns: number) {
  // The checklist can truncate action lists to 64 IDs. Each update reveals another page.
  // Individual reports include IDs for a direct finish. Bulk summaries may spill.
  const compact = work.summaries > 0 && work.decisions === work.summaries && work.decisions <= 64;
  const pages = compact ? 0 : Math.min(turns - 1, Math.ceil(work.decisions / 64));
  const envelope = deliveryLimit + framing;
  // Estimate one KiB per individual report plus framing, with room for at least one full envelope.
  const peers = Math.max(0, work.summaries - 1);
  const summaries = compact
    ? Math.max(envelope, work.decisions * 1024) + peers * framing
    : work.summaries * envelope;
  let input = root.input + summaries;
  protect(reserve, root, input);
  for (let i = 0; i < pages; i++) {
    input += root.output + envelope;
    protect(reserve, root, input);
  }
}

export function headroom(
  role: string,
  root: Estimate,
  challenge: Estimate,
  verification = false,
  work: Completion = { summaries: 0, decisions: 0 },
  turns = rootTurns,
) {
  const reserve = { ...emptyReserve };
  if (role !== "worker" && role !== "rubric") return reserve;
  completion(reserve, root, work, turns);
  if (!verification) protect(reserve, challenge, challenge.input, 3);
  if (role === "rubric") {
    protect(reserve, root, root.input);
    protect(reserve, challenge, challenge.input);
  }
  return reserve;
}

export function allowance(
  limits: ReviewOptions["limits"],
  total: CheckReport["spend"],
  estimate: Estimate,
  reserve: Capacity,
) {
  const { output, inputRate, outputRate } = estimate;
  const available = {
    calls: Math.max(0, limits.maxCalls - total.requests),
    tokens: Math.max(0, limits.maxTokens - total.tokens),
    usd: Math.max(0, limits.maxUsd - total.usd),
  };
  const room = available.tokens - reserve.tokens;
  const dollars = (available.usd - reserve.usd) * 1e6;
  const near =
    room < estimate.conservative + output ||
    dollars < estimate.conservative * inputRate + output * outputRate;
  const input = near ? Math.max(estimate.input, estimate.conservative) : estimate.input;
  const remaining = dollars - input * inputRate;
  const cap = room - input;
  const maxTokens = Math.floor(Math.min(output, cap, outputRate ? remaining / outputRate : output));
  const denied = (dimension: "tokens" | "usd" | "calls") => ({
    dimension,
    available,
    protected: reserve,
    estimatedInput: input,
    requestedOutput: output,
    conservative:
      input > estimate.input &&
      dimension !== "calls" &&
      room > estimate.input &&
      dollars >= estimate.input * inputRate + outputRate,
  });
  if (available.calls <= reserve.calls) return denied("calls");
  if (cap < 1) return denied("tokens");
  if (dollars <= 0 || remaining < outputRate) return denied("usd");
  if (maxTokens < 1 || !Number.isFinite(maxTokens)) return denied("tokens");
  return { maxTokens, input, usd: (input * inputRate + maxTokens * outputRate) / 1e6 };
}
