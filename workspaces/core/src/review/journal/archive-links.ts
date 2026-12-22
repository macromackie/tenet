import { assignmentDelivery } from "./assignment-entry.ts";
import { Schema, Option } from "effect";
import { AssistantEntry, ToolResultEntry, type EntryRecord } from "@earendil-works/pi-durable";
import type { ChecklistDoc, EntryLink, Op } from "../../check/index.ts";
import { Digest } from "../../snapshot/index.ts";
import { committed, deliveredRefs, type JournalEntry, type Page } from "./delivery-links.ts";

export function calls(entry: EntryRecord) {
  const ids: string[] = [];
  for (const message of entry.model ?? []) {
    if (AssistantEntry.is(entry) && message.role === "assistant")
      for (const block of message.content) if (block.type === "toolCall") ids.push(block.id);
    if (ToolResultEntry.is(entry) && message.role === "toolResult") ids.push(message.toolCallId);
  }
  return ids;
}
export const Binding = Schema.Struct({
  rubric: Digest,
  conversation: Schema.Natural,
  submission: Schema.Natural,
  task: Schema.Natural,
});
const Saved = Schema.Struct({
  conversation: Schema.Natural,
  call: Schema.String,
  claims: Schema.Array(Digest),
  ids: Schema.Array(Schema.String),
});
export const SavedCalls = Schema.Record(
  Schema.String.check(Schema.isPattern(/^(?:0|[1-9]\d*)$/u)),
  Schema.Union([Saved, Binding]),
).check(
  Schema.makeFilter((calls) =>
    Object.entries(calls).every(
      ([key, value]) => !("rubric" in value) || Number(key) === value.task,
    ),
  ),
);
type Commands = Map<number, readonly Digest[]>;
type Tasks = Map<string, number>;
export function links({
  doc,
  records,
  saved,
}: {
  doc: ChecklistDoc;
  records: readonly EntryRecord[];
  saved: typeof SavedCalls.Type;
}) {
  const result: EntryLink[] = [];
  const judges = new Map<number, typeof Binding.Type>();
  const tasks = new Map<string, number>();
  const commands: Commands = new Map();
  for (const [task, value] of Object.entries(saved)) {
    if ("rubric" in value) {
      judges.set(value.conversation, value);
      continue;
    }
    commands.set(Number(task), value.claims);
    tasks.set(value.conversation + "/" + value.call, Number(task));
  }
  for (const entry of records) {
    if (!ToolResultEntry.is(entry) || !entry.byTaskId) continue;
    for (const call of calls(entry)) tasks.set(entry.conversationId + "/" + call, entry.byTaskId);
  }
  for (const entry of records) {
    const judge = judges.get(entry.conversationId);
    if (!judge) index({ doc, entry, tasks, result, commands });
    else
      result.push({
        conversation: judge.conversation,
        task: judge.task,
        entry: entry.id,
        kind: entry.kind,
        worker: "rubric/" + judge.rubric,
        run: doc.run,
        call: null,
        claims: [],
        rows: [],
        artifact: null,
      });
  }
  return result;
}
function invocations({ doc, entry, tasks }: JournalEntry & { tasks: Tasks }) {
  const assignment = assignmentDelivery(doc, entry);
  if (assignment) return [{ call: assignment.call, task: assignment.task, tool: true }];
  const ids = calls(entry);
  const tool = ToolResultEntry.is(entry);
  const owner = entry.byTaskId ?? null;
  return (ids.length ? ids : [null]).map((call) => ({
    call,
    tool,
    task:
      tool && doc.consultations ? owner : (tasks.get(entry.conversationId + "/" + call) ?? owner),
  }));
}
type IndexEntry = JournalEntry & { tasks: Tasks; result: EntryLink[]; commands: Commands };
function index(input: IndexEntry) {
  const { doc, entry, result, commands } = input;
  const conversation = entry.conversationId;
  const batch = doc.batches.find((b) => b.conversation === conversation);
  const object = receipt(input);
  for (const { call, task, tool } of invocations(input)) {
    const refs = doc.evidence.filter(
      (x) => !x.origin && x.conversation === conversation && x.call === call,
    );
    const changed = commands.get(task ?? -1) ?? [];
    const common = {
      conversation,
      entry: entry.id,
      call,
      task,
      kind: entry.kind,
      worker: batch?.worker ?? "root",
    };
    const page = tool && doc.consultations ? committed({ doc, entry, link: common }) : undefined;
    const visible = page ? deliveredRefs({ refs, page }) : refs;
    result.push(...linked({ doc, common, changed, object, refs: visible, tool, page }));
  }
}
type LinkInput = {
  doc: ChecklistDoc;
  common: Omit<EntryLink, "claims" | "rows" | "artifact">;
  changed: readonly Digest[];
  page: Page | undefined;
  object: Digest | null;
  refs: ChecklistDoc["evidence"];
  tool: boolean;
};
function linked({ doc, common, changed, object, refs, tool, page }: LinkInput): EntryLink[] {
  if (!tool || !refs.length) {
    const claims = [
      ...new Set([...refs.map((ref) => ref.claim), ...changed, ...(page?.claims ?? [])]),
    ];
    const rows = doc.rows
      .filter((row) => row.claims.some((id) => claims.includes(id)))
      .map((row) => row.id);
    return [{ ...common, claims, rows, artifact: object, ...page?.details }];
  }
  return refs.map((ref) => ({
    ...common,
    claims: [ref.claim],
    rows: doc.claims.filter((c) => c.id === ref.claim).map((c) => c.row),
    observation: ref.id,
    artifact: ref.excerpt,
    ...page?.details,
  }));
}
const readReceipt = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ receipt: Digest })),
);
function receipt({ doc, entry }: JournalEntry) {
  if (!ToolResultEntry.is(entry)) return null;
  for (const msg of entry.model ?? []) {
    if (msg.role !== "toolResult" || !["probe", "read"].includes(msg.toolName)) continue;
    for (const b of msg.content) {
      if (b.type !== "text") continue;
      const r = Option.getOrNull(readReceipt(b.text));
      if (r && doc.settledProbes.some((x) => x.object === r.receipt)) return r.receipt;
    }
  }
  return null;
}
export function affected({ doc, command }: { doc: ChecklistDoc; command: Op["command"] }) {
  if (command.kind === "report") return command.decisions.map((decision) => decision.part.claim);
  if (command.kind !== "finish" && command.kind !== "update") return [];
  return [
    ...command.decide.map((d) => d.part.claim),
    ...doc.decisions.filter((d) => command.accept.includes(d.id)).map((d) => d.part.claim),
    ...(command.kind === "update" ? command.reopen.map((p) => p.claim) : []),
  ];
}
