import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type ToolCall,
} from "@earendil-works/pi-ai";
import { Deferred, Effect, Exit, Fiber, Option, Schema } from "effect";
import { fingerprint } from "@tenet/core/snapshot";
import type { ReviewOptions, StreamFn } from "@tenet/core/review";
import { main } from "../../../core/src/cli/program.ts";
import type { Invocation } from "./examples.ts";

type TranscriptContext = Parameters<StreamFn>[1];

const route = {
  provider: "openrouter",
  modelId: "openai/gpt-6.1-terra",
  effort: "off",
} as const;

export const scriptedOptions: ReviewOptions = {
  coordinator: route,
  worker: route,
  limits: {
    maxWallMs: 30_000,
    maxCalls: 128,
    maxSpawns: 32,
    maxTokens: 1_000_000,
    maxUsd: 5,
    maxConcurrency: 4,
  },
  trust: fingerprint("tenet-web-walkthrough"),
};

const ProbeEntry = Schema.Struct({ id: Schema.NonEmptyString });
const ClaimEntry = Schema.Struct({ id: Schema.NonEmptyString });
const ChecklistPayload = Schema.fromJsonString(
  Schema.Struct({
    items: Schema.Array(ClaimEntry),
    probes: Schema.optionalKey(Schema.Array(ProbeEntry)),
    undeliveredReceipts: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
    next: Schema.NullOr(Schema.Number),
  }),
);
const FinishPayload = Schema.fromJsonString(
  Schema.Struct({
    probes: Schema.optionalKey(Schema.Array(ProbeEntry)),
    outstanding: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
  }),
);
const RubricExcerpt = Schema.Struct({
  ref: Schema.NonEmptyString,
  role: Schema.optionalKey(Schema.NonEmptyString),
  quote: Schema.NonEmptyString,
});
const RubricPayload = Schema.fromJsonString(
  Schema.Struct({
    schema: Schema.Literal("tenet.rubric-evidence/1"),
    criterion: Schema.NonEmptyString,
    excerpts: Schema.Array(RubricExcerpt),
  }),
);

const decodeChecklist = Schema.decodeUnknownOption(ChecklistPayload);
const decodeFinish = Schema.decodeUnknownOption(FinishPayload);
const decodeRubric = Schema.decodeUnknownOption(RubricPayload);

const counterpartRole: Record<string, string> = {
  "decision-owner": "consumer",
  "capability-boundary": "consumer",
  "lifecycle-owner": "production",
  "durable-test": "test",
  "test-resilience": "production",
  "policy-relevance": "production",
  "automation-purpose": "consumer",
  "extension-locality": "consumer",
};

const syntax = new Set(
  (
    "as assert async await break case catch class const continue def default do else enum export " +
    "extends false finally fn for from function if implements import in interface let match new " +
    "null None of pass private pub public raise return self static struct super switch this throw " +
    "true try type typeof undefined use var void while with yield"
  ).split(" "),
);

function toolReply(calls: ToolCall[]) {
  return fauxAssistantMessage(calls, { stopReason: "toolUse" });
}

function textOf(content: string | readonly { type: string; text?: string }[]) {
  if (typeof content === "string") return content;
  return content
    .flatMap((block) => (block.type === "text" && block.text ? [block.text] : []))
    .join("\n");
}

function calledProbes(ctx: TranscriptContext) {
  const targets = new Set<string>();
  for (const message of ctx.messages) {
    if (message.role !== "assistant") continue;
    for (const block of message.content) {
      if (block.type !== "toolCall" || block.name !== "probe") continue;
      const target = block.arguments.target;
      if (typeof target === "string") targets.add(target);
    }
  }
  return targets;
}

function toolTexts(ctx: TranscriptContext, name: string) {
  return ctx.messages.flatMap((message) =>
    message.role === "toolResult" && message.toolName === name ? [textOf(message.content)] : [],
  );
}

function collectPending(
  checklists: readonly (typeof ChecklistPayload.Type)[],
  finishes: readonly (typeof FinishPayload.Type)[],
  seen: Set<string>,
) {
  const latest = finishes.at(-1)?.probes ?? checklists.at(-1)?.probes ?? [];
  const unread = checklists.at(-1)?.undeliveredReceipts ?? [];
  return [...new Set([...latest.map((probe) => probe.id), ...unread])].filter(
    (id) => !seen.has(id),
  );
}

function openClaims(
  checklists: readonly (typeof ChecklistPayload.Type)[],
  finishes: readonly (typeof FinishPayload.Type)[],
) {
  const latest = finishes.at(-1)?.outstanding;
  if (latest) return [...new Set(latest)];
  return [...new Set(checklists.flatMap((page) => page.items.map((item) => item.id)))];
}

function coordinate(ctx: TranscriptContext) {
  const checklists = toolTexts(ctx, "checklist").flatMap((text) => {
    const parsed = decodeChecklist(text);
    return Option.isSome(parsed) ? [parsed.value] : [];
  });
  if (!checklists.length) return toolReply([fauxToolCall("checklist", {})]);
  const finishes = toolTexts(ctx, "finish").flatMap((text) => {
    const parsed = decodeFinish(text);
    return Option.isSome(parsed) ? [parsed.value] : [];
  });
  const pending = collectPending(checklists, finishes, calledProbes(ctx));
  if (pending.length) {
    return toolReply(pending.map((target) => fauxToolCall("probe", { target, wait: true })));
  }
  const next = checklists.at(-1)?.next ?? null;
  if (next !== null) return toolReply([fauxToolCall("checklist", { cursor: next })]);
  const decide = openClaims(checklists, finishes).map((claim) => ({
    claim,
    outcome: "inconclusive",
    reason: "Semantic contract review requires live model judgment.",
    refs: [],
    receipts: [],
    defects: [],
  }));
  return toolReply([fauxToolCall("finish", { accept: [], decide })]);
}

function pickIdentifier(quote: string) {
  const tokens = quote.match(/[$_\p{ID_Start}][$_\p{ID_Continue}]*/gu) ?? [];
  return tokens.find((token) => /\p{L}/u.test(token) && !syntax.has(token));
}

function pickQuote(quote: string, policy: boolean) {
  if (!policy) return pickIdentifier(quote);
  const lines = quote.split("\n").map((line) => line.replace(/^[-*]\s+/u, "").trim());
  return lines.find((line) => (line.match(/[$_\p{ID_Continue}]+/gu) ?? []).length >= 2);
}

function extractPair(packet: typeof RubricPayload.Type) {
  const needed = counterpartRole[packet.criterion];
  if (!needed) return null;
  const subject = packet.excerpts.find((excerpt) => excerpt.role === "subject");
  const other = packet.excerpts.find((excerpt) => excerpt.role === needed);
  if (!subject || !other) return null;
  const subQuote = pickQuote(subject.quote, packet.criterion === "policy-relevance");
  const otherQuote = pickIdentifier(other.quote);
  if (!subQuote || !otherQuote) return null;
  const refs = subject.ref === other.ref ? [subject.ref] : [subject.ref, other.ref];
  return { refs, subQuote, otherQuote };
}

function judgeRubric(ctx: TranscriptContext) {
  const userText = ctx.messages
    .filter((message) => message.role === "user")
    .map((message) => textOf(message.content))
    .at(-1);
  const parsed = userText ? decodeRubric(userText) : Option.none();
  const pair = Option.isSome(parsed) ? extractPair(parsed.value) : null;
  if (!pair) {
    return fauxAssistantMessage(
      JSON.stringify({
        kind: "gap",
        reason: "Paired excerpts are unavailable for this criterion in the walkthrough fixture.",
      }),
    );
  }
  return fauxAssistantMessage(
    JSON.stringify({
      kind: "judgment",
      value: 1,
      refs: pair.refs,
      reason: `The module defines "${pair.subQuote}" beside its owning provider boundary without indirection.`,
      counterexample: `Downstream "${pair.otherQuote}" invokes the helper directly without branching through a shared dispatcher.`,
    }),
  );
}

function answerQuestion(ctx: TranscriptContext) {
  const corpus = ctx.messages
    .map((message) =>
      message.role === "user" || message.role === "system" ? textOf(message.content) : "",
    )
    .join("\n");
  const target = /\bR\d+\/F\d+\b/u.exec(corpus)?.[0] ?? /\bR\d+\b/u.exec(corpus)?.[0];
  const evidence = /^(E\d+)\s+R\d+\s+/mu.exec(corpus)?.[1];
  const citations = evidence ? [evidence] : target ? [target] : [];
  const scope = target ? `In ${target}, ` : "";
  const answer = `${scope}move the helper beside its caller and rerun check.`;
  return fauxAssistantMessage(JSON.stringify({ answer, citations }));
}

function declaredTools(ctx: TranscriptContext) {
  return ctx.messages.flatMap((message) =>
    message.role === "system" ? (message.toolsAdded?.map((tool) => tool.name) ?? []) : [],
  );
}

export function scriptedStream(options?: { slow?: boolean; onTurn?: () => void }): StreamFn {
  const faux = fauxProvider({
    provider: "openrouter",
    api: "faux",
    models: [{ id: route.modelId, reasoning: true }],
    ...(options?.slow ? { tokensPerSecond: 5 } : {}),
  });
  const step = (ctx: TranscriptContext) => {
    options?.onTurn?.();
    const names = declaredTools(ctx);
    if (names.includes("probe") && names.includes("finish")) return coordinate(ctx);
    if (names.length === 0) return judgeRubric(ctx);
    return answerQuestion(ctx);
  };
  faux.setResponses(Array.from({ length: 64 }, () => step));
  return faux.provider.streamSimple.bind(faux.provider);
}

export const executeInProcess = Effect.fn("tenet.web.executeInProcess")(function* (
  cwd: string,
  call: Invocation,
  version: string,
) {
  const out: string[] = [];
  const err: string[] = [];
  const cancelling = call.expectedExit === 130;
  const ready = cancelling ? Deferred.makeUnsafe<void>() : null;
  const io = {
    cwd: () => cwd,
    out: (chunk: string) => {
      out.push(chunk);
    },
    err: (chunk: string) => {
      err.push(chunk);
    },
    tty: false,
    env: {},
  };
  const stream = scriptedStream({
    slow: cancelling,
    ...(ready ? { onTurn: () => Deferred.doneUnsafe(ready, Effect.void) } : {}),
  });
  const program = main(call.argv, version, io, {
    options: scriptedOptions,
    provider: { stream },
  });
  if (!ready) {
    const code = yield* program;
    return { code, stdout: out.join(""), stderr: err.join("") };
  }
  const fiber = yield* Effect.forkChild(program);
  yield* Deferred.await(ready);
  yield* Fiber.interrupt(fiber);
  const exit = yield* Fiber.await(fiber);
  if (!Exit.isSuccess(exit)) err.push("tenet · Command cancelled.\n");
  const code = Exit.isSuccess(exit) ? exit.value : 130;
  return { code, stdout: out.join(""), stderr: err.join("") };
}, Effect.scoped);
