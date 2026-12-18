import { normalizeContext, type Context, type ModelCost } from "@earendil-works/pi-ai";
import { tokens as chargedTokens } from "./ledger.ts";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";

export const generationLimit = {
  coordinator: 4096,
  reviewer: 2048,
  challenger: 1536,
  ask: 4096,
  rubric: 512,
} as const;
export const framing = 256;
export function estimate(context: Context, cost: ModelCost, output: number, bucket?: string) {
  const { messages } = normalizeContext(context);
  const transcript = messages.map((m) => {
    if (m.role !== "assistant") return m;
    if (bucket && bucket !== "models/" + m.provider + "/" + m.model)
      return { ...m, stopReason: "aborted" as const };
    const totalTokens = chargedTokens(m.usage);
    if (totalTokens === m.usage.totalTokens) return m;
    return { ...m, usage: { ...m.usage, totalTokens } };
  });
  const { tokens, usageTokens, trailingTokens, lastUsageIndex } = estimateContextTokens(transcript);
  const tail = transcript.slice((lastUsageIndex ?? -1) + 1);
  const rates = [cost, ...(cost.tiers ?? [])];
  return {
    input: tokens + Math.ceil(trailingTokens * 0.15) + framing,
    measured: usageTokens,
    trailing: trailingTokens,
    conservative: usageTokens + Buffer.byteLength(JSON.stringify(tail)) + framing,
    output,
    inputRate: Math.max(...rates.map((r) => Math.max(r.input, r.cacheWrite, r.cacheRead))),
    outputRate: Math.max(...rates.map((r) => r.output)),
  };
}
export type Estimate = ReturnType<typeof estimate>;
