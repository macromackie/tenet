import { Effect, Option, Schema as S } from "effect";
import type {
  AssistantMessage,
  SystemMessage,
  ToolCall,
  ToolResultMessage,
  UserMessage,
} from "@earendil-works/pi-ai";
import {
  AssistantEntry,
  CompactionEntry,
  ToolResultEntry,
  type EntryRecord,
} from "@earendil-works/pi-durable";
import type { Archive, Decision, EntryLink } from "../../check/index.ts";
import { load, type History } from "./load-archive.ts";
import { redact, unavailable } from "../journal/review-errors.ts";

export type TranscriptDecision = { id: string; outcome: string; claim: string };
export type TranscriptTool = {
  id: string;
  name: string;
  argsRef: number;
  resultRef: number | null;
  isError: boolean;
  durationMs?: number;
  truncated?: boolean;
  claims: string[];
  decisions: TranscriptDecision[];
};
export type TranscriptUsage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  cost?: number;
};
export type TranscriptTurn = {
  conversation: number;
  entry: number;
  model?: string;
  stopReason?: string;
  usage?: TranscriptUsage;
  textRefs: number[];
  tools: TranscriptTool[];
};
export type TranscriptCompaction = { entry: number; summaryRef: number; reason?: string };
export type TranscriptConversation = {
  systemRefs: number[];
  promptRefs: number[];
  compactions: TranscriptCompaction[];
};
export type Transcript = {
  chunks: string[];
  conversations: Record<number, TranscriptConversation>;
  turns: Record<string, TranscriptTurn>;
};

function table(chunks: string[]) {
  const refs = new Map<string, number>();
  return (raw: string) => {
    const text = redact(raw);
    return refs.getOrInsertComputed(text, () => chunks.push(text) - 1);
  };
}
type Ref = ReturnType<typeof table>;

function texts(content: UserMessage["content"]) {
  if (typeof content === "string") return [content];
  return content.flatMap((b) => (b.type === "text" ? [b.text] : []));
}

function system(message: SystemMessage, ref: Ref) {
  const refs = texts(message.content).filter(Boolean).map(ref);
  for (const section of Object.values(message.sections ?? {}))
    if (section !== null) refs.push(ref(section));
  for (const tool of message.toolsAdded ?? []) refs.push(ref(JSON.stringify(tool)));
  return refs;
}

function usage({
  input,
  output,
  cacheRead,
  cacheWrite,
  reasoning,
  cost,
}: AssistantMessage["usage"]) {
  const result: TranscriptUsage = { input, output, cacheRead, cacheWrite };
  if (S.is(S.Natural)(reasoning)) result.reasoning = reasoning;
  if (cost) result.cost = cost.total;
  return result;
}

const envelope = S.Struct({
  ok: S.optionalKey(S.Boolean),
  ids: S.optionalKey(S.Array(S.String)),
  refs: S.optionalKey(S.Array(S.String)),
  truncated: S.optionalKey(S.Boolean),
  next: S.optionalKey(S.Unknown),
  cursor: S.optionalKey(S.Unknown),
});
const decode = S.decodeUnknownOption(S.fromJsonString(envelope));
const details = S.decodeUnknownOption(envelope);
const accepted = S.decodeUnknownOption(S.Struct({ accept: S.Array(S.String) }));

function paged(data: typeof envelope.Type | undefined) {
  return data?.truncated || data?.next != null || data?.cursor != null;
}

function callKey(conversation: number, entry: number, call: string | null) {
  return conversation + "/" + entry + "/" + call;
}
function attribution(history: History) {
  const links = Map.groupBy(history.archive.links, (l) => callKey(l.conversation, l.entry, l.call));
  const decisions = new Map(history.doc.decisions.map((d) => [d.id, d]));
  const pages = new Set(
    history.doc.deliveries
      ?.filter((d) => d.cursor !== null)
      .map((d) => d.conversation + "/" + d.task + "/" + d.call + "/" + d.text),
  );
  return { links, decisions, pages };
}
type Attribution = ReturnType<typeof attribution>;
type Pending = { tool: TranscriptTool; accept: readonly string[] };

function claims(links: EntryLink[]) {
  return [...new Set(links.flatMap((l) => l.claims))].map(redact);
}
function decisionIds(
  { tool, accept }: Pending,
  data?: typeof envelope.Type,
  meta?: typeof envelope.Type,
) {
  const linked = new Set<string>();
  if (!["report", "update", "finish"].includes(tool.name)) return linked;
  for (const id of data?.ids ?? meta?.refs ?? []) linked.add(id);
  if (data?.ok) for (const id of accept) linked.add(id);
  return linked;
}

function decisions(tool: TranscriptTool, linked: Set<string>, index: Map<string, Decision>) {
  const matched: TranscriptDecision[] = [];
  for (const id of linked) {
    const d = index.get(id);
    if (!d || !tool.claims.includes(d.part.claim)) continue;
    matched.push({ id: redact(id), outcome: redact(d.outcome), claim: redact(d.part.claim) });
  }
  return matched;
}

class Projection {
  readonly output: Transcript = { chunks: [], conversations: {}, turns: {} };
  private readonly ref = table(this.output.chunks);
  private readonly pending = new Map<string, Pending>();
  constructor(private readonly index: Attribution) {}

  entry(row: EntryRecord) {
    const conversation = (this.output.conversations[row.conversationId] ??= {
      systemRefs: [],
      promptRefs: [],
      compactions: [],
    });
    for (const message of row.model ?? []) {
      switch (message.role) {
        case "system":
          conversation.systemRefs.push(...system(message, this.ref));
          break;
        case "user":
          this.prompt(row, message, conversation);
          break;
        case "assistant":
          if (AssistantEntry.is(row)) this.turn(row, message);
          break;
        case "toolResult":
          if (ToolResultEntry.is(row)) this.result(row, message);
          break;
      }
    }
  }

  private prompt(row: EntryRecord, message: UserMessage, conversation: TranscriptConversation) {
    const parts = texts(message.content);
    if (!CompactionEntry.is(row)) {
      conversation.promptRefs.push(...parts.map(this.ref));
      return;
    }
    const summary: TranscriptCompaction = { entry: row.id, summaryRef: this.ref(parts.join("\n")) };
    if (row.data?.reason) summary.reason = redact(row.data.reason);
    conversation.compactions.push(summary);
  }

  private turn(row: EntryRecord, message: AssistantMessage) {
    const turn: TranscriptTurn = {
      conversation: row.conversationId,
      entry: row.id,
      textRefs: [],
      tools: [],
    };
    if (message.model) turn.model = redact(message.model);
    if (message.stopReason) turn.stopReason = redact(message.stopReason);
    if (message.usage) turn.usage = usage(message.usage);
    for (const block of message.content) {
      if (block.type === "text") turn.textRefs.push(this.ref(block.text));
      if (block.type === "toolCall") turn.tools.push(this.call(row, block));
    }
    this.output.turns[row.conversationId + "/" + row.id] = turn;
  }

  private call(row: EntryRecord, block: ToolCall) {
    const tool: TranscriptTool = {
      id: redact(block.id),
      name: redact(block.name),
      argsRef: this.ref(JSON.stringify(block.arguments)),
      resultRef: null,
      isError: false,
      claims: claims(this.index.links.get(callKey(row.conversationId, row.id, block.id)) ?? []),
      decisions: [],
    };
    const accept = Option.getOrUndefined(accepted(block.arguments))?.accept ?? [];
    this.pending.set(row.conversationId + "/" + block.id, { tool, accept });
    return tool;
  }

  private result(row: EntryRecord, message: ToolResultMessage) {
    const key = row.conversationId + "/" + message.toolCallId;
    const pending = this.pending.get(key);
    if (!pending) return;
    this.pending.delete(key);
    const { tool } = pending;
    const text = texts(message.content).join("\n");
    const data = Option.getOrUndefined(decode(text));
    const meta = Option.getOrUndefined(details(message.details));
    const links =
      this.index.links.get(callKey(row.conversationId, row.id, message.toolCallId)) ?? [];
    tool.resultRef = this.ref(text);
    tool.isError = message.isError || data?.ok === false;
    if (message.durationMs !== undefined) tool.durationMs = message.durationMs;
    tool.truncated =
      paged(data) ||
      paged(meta) ||
      links.some((l) =>
        this.index.pages.has(l.conversation + "/" + l.task + "/" + l.call + "/" + l.delivery),
      );
    tool.claims = [...new Set([...tool.claims, ...claims(links)])];
    tool.decisions = decisions(tool, decisionIds(pending, data, meta), this.index.decisions);
  }
}

export const inspectTranscript = Effect.fn("tenet.review.inspectTranscript")(function* (
  archive: Archive,
) {
  const history = yield* load(archive);
  return yield* Effect.try({
    try: () => {
      const view = new Projection(attribution(history));
      for (const row of history.index.values()) view.entry(row);
      return view.output;
    },
    catch: unavailable,
  });
});
