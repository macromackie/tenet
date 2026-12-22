import {
  normalizeContext,
  type Context,
  type Message,
  type ModelCost,
} from "@earendil-works/pi-ai";
import { tokens as chargedTokens } from "./ledger.ts";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";

export const generationLimit = {
  coordinator: 8192,
  worker: 8192,
  ask: 4096,
  rubric: 512,
} as const;
export const framing = 256;

function visible(message: Message) {
  const { role, content } = message;
  if (message.role === "system") {
    const { sections, toolsAdded, toolsRemoved } = message;
    return { role, content, sections, toolsAdded, toolsRemoved };
  }
  if (message.role === "toolResult") {
    const { toolCallId, toolName, isError } = message;
    return { role, content, toolCallId, toolName, isError };
  }
  return { role, content };
}

function bounded(message: Message) {
  if (message.role === "assistant" && ["aborted", "error"].includes(message.stopReason))
    return false;
  if (typeof message.content === "string") return true;
  return message.content.every((block) => block.type === "text" || block.type === "toolCall");
}

function bytes(message: Message) {
  // OpenAI wraps tool schemas and serializes call arguments as strings.
  let extra = 0;
  if (message.role === "system") extra = (message.toolsAdded?.length ?? 0) * 64;
  if (message.role === "assistant") {
    for (const block of message.content)
      if (block.type === "toolCall")
        extra += 64 + Buffer.byteLength(JSON.stringify(block.arguments));
  }
  return Buffer.byteLength(JSON.stringify(visible(message))) + extra + 1;
}

export function rates(cost: ModelCost, upper = Infinity) {
  let inputRate = Math.max(cost.input, cost.cacheRead, cost.cacheWrite);
  let outputRate = cost.output;
  for (const tier of cost.tiers ?? []) {
    if (upper <= tier.inputTokensAbove) continue;
    inputRate = Math.max(inputRate, tier.input, tier.cacheRead, tier.cacheWrite);
    outputRate = Math.max(outputRate, tier.output);
  }
  return { inputRate, outputRate };
}

function prefix(message: Message, bucket?: string): Message {
  if (message.role !== "assistant") return message;
  if (bucket && bucket !== "models/" + message.provider + "/" + message.model)
    return { ...message, stopReason: "aborted" };
  const totalTokens = chargedTokens(message.usage);
  if (totalTokens === message.usage.totalTokens) return message;
  return { ...message, usage: { ...message.usage, totalTokens } };
}

export function estimate(context: Context, cost: ModelCost, output: number, bucket?: string) {
  const { messages } = normalizeContext(context);
  const transcript = messages.map((message) => prefix(message, bucket));
  const { tokens, usageTokens, trailingTokens, lastUsageIndex } = estimateContextTokens(transcript);
  const tail = transcript.slice((lastUsageIndex ?? -1) + 1);
  const input = tokens + Math.ceil(trailingTokens * 0.15) + framing;
  const conservative = usageTokens + tail.reduce((sum, m) => sum + bytes(m), 2) + framing;
  const supported = bucket?.startsWith("models/openrouter/openai/");
  const upper = supported && tail.every(bounded) ? Math.max(input, conservative) : Infinity;
  return {
    input,
    measured: usageTokens,
    trailing: trailingTokens,
    conservative,
    output,
    cost,
    ...rates(cost, upper),
  };
}
export type Estimate = ReturnType<typeof estimate>;
