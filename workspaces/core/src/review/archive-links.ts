import { assignmentDelivery } from "./assignment-entry.ts";
import { Schema, Option } from "effect";
import { AssistantEntry, ToolResultEntry, type EntryRecord } from "@earendil-works/pi-durable";
import {
  type ChecklistDoc,
  type Consultation,
  type Delivery,
  type EntryLink,
  Op,
  Reply,
} from "../check/index.ts";
import { Digest, hashBytes } from "../snapshot/index.ts";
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
const Saved = Schema.Union([
  Schema.Struct({ op: Op, reply: Reply, call: Schema.String }),
  Schema.Struct({
    conversation: Schema.Natural,
    call: Schema.String,
    claims: Schema.Array(Digest),
    ids: Schema.Array(Schema.String),
  }),
]);
type Commands = Map<number, typeof Saved.Type>;
function toolTasks(records: EntryRecord[], tasks: Map<string, number>) {
  for (const e of records)
    if (ToolResultEntry.is(e) && e.byTaskId)
      for (const call of calls(e)) tasks.set(e.conversationId + "/" + call, e.byTaskId);
}
function bindings(saved: Record<string, unknown>) {
  const judges = new Map<number, typeof Binding.Type>();
  for (const [key, value] of Object.entries(saved)) {
    if (Schema.is(Binding)(value) && Number(key) === value.task)
      judges.set(value.conversation, value);
  }
  return judges;
}
export function links(
  doc: ChecklistDoc,
  records: EntryRecord[],
  saved: Record<string, unknown>,
  legacy = false,
) {
  const result: EntryLink[] = [];
  const judges = bindings(saved);
  const tasks = new Map<string, number>();
  const commands: Commands = new Map();
  for (const [task, value] of Object.entries(saved)) {
    if (!Schema.is(Saved)(value)) continue;
    commands.set(Number(task), value);
    tasks.set(
      ("op" in value ? value.op.conversation : value.conversation) + "/" + value.call,
      Number(task),
    );
  }
  toolTasks(records, tasks);
  for (const e of records) {
    const judge = judges.get(e.conversationId);
    if (!judge) index(doc, e, tasks, result, commands, legacy);
    else
      result.push({
        conversation: judge.conversation,
        task: judge.task,
        entry: e.id,
        kind: e.kind,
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
function taskId(e: EntryRecord, call: string | null, tasks: Map<string, number>, direct: boolean) {
  if (direct) return e.byTaskId ?? null;
  return tasks.get(e.conversationId + "/" + call) ?? e.byTaskId ?? null;
}
function invocation(doc: ChecklistDoc, e: EntryRecord, tasks: Map<string, number>) {
  const assignment = assignmentDelivery(doc, e);
  if (assignment) return [{ call: assignment.call, task: assignment.task, tool: true }];
  const ids = calls(e);
  const tool = ToolResultEntry.is(e);
  return (ids.length ? ids : [null]).map((call) => ({
    call,
    tool,
    task: taskId(e, call, tasks, tool && !!doc.consultations),
  }));
}
function index(
  doc: ChecklistDoc,
  e: EntryRecord,
  tasks: Map<string, number>,
  result: EntryLink[],
  commands: Commands,
  legacy: boolean,
) {
  const conversation = e.conversationId;
  const batch = doc.batches.find((b) => b.conversation === conversation);
  const object = receipt(doc, e);
  for (const { call, task, tool } of invocation(doc, e, tasks)) {
    const refs = doc.evidence.filter(
      (x) => !x.origin && x.conversation === conversation && x.call === call,
    );
    const command = commands.get(task ?? -1);
    const common = {
      conversation,
      entry: e.id,
      call,
      task,
      kind: e.kind,
      worker: batch?.worker ?? "root",
    };
    const input = { doc, common, command, object, refs, tool, legacy };
    if (tool && doc.consultations && !legacy) {
      const page = committed(doc, e, common);
      const visible = deliveredRefs(refs, page);
      const items = linked({ ...input, refs: visible });
      result.push(...items.map((item) => withProvenance(doc, item, page)));
    } else result.push(...linked(input));
  }
}
function withProvenance(doc: ChecklistDoc, item: EntryLink, page: ReturnType<typeof committed>) {
  if (item.observation || !page.claims.length) return { ...item, ...page.details };
  const scope = attribution(doc, [], [...item.claims, ...page.claims]);
  return { ...item, ...scope, ...page.details };
}
function deliveredRefs(refs: ChecklistDoc["evidence"], page: ReturnType<typeof committed>) {
  return refs.filter(
    (x) =>
      (page.refs.has(x.parent ?? x.id) || (x.receipt && page.refs.has(x.receipt))) &&
      (x.task === page.owner || !!x.parent) &&
      (!x.consultation || page.selected.has(x.consultation)),
  );
}
type LinkInput = {
  doc: ChecklistDoc;
  common: Omit<EntryLink, "claims" | "rows" | "artifact">;
  command: typeof Saved.Type | undefined;
  object: Digest | null;
  refs: ChecklistDoc["evidence"];
  tool: boolean;
  legacy: boolean;
};
function linked({ doc, common, command, object, refs, tool, legacy }: LinkInput): EntryLink[] {
  if (legacy) {
    const artifact = tool ? (object ?? refs[0]?.excerpt ?? null) : null;
    const prior = legacyClaims(doc, command, object, common);
    return [{ ...common, ...attribution(doc, refs, prior), artifact }];
  }
  if (!tool || !refs.length)
    return [{ ...common, ...attribution(doc, refs, affected(doc, command)), artifact: object }];
  return refs.map((ref) => ({
    ...common,
    claims: [ref.claim],
    rows: doc.claims.filter((c) => c.id === ref.claim).map((c) => c.row),
    observation: ref.id,
    artifact: ref.excerpt,
  }));
}
function attribution(
  doc: ChecklistDoc,
  refs: ChecklistDoc["evidence"],
  changed: readonly Digest[],
) {
  const claims = [...new Set([...refs.map((x) => x.claim), ...changed])];
  const rows = doc.rows
    .filter((row) => row.claims.some((id) => claims.includes(id)))
    .map((r) => r.id);
  return { claims, rows };
}

// The storage rebuild checks the exact sealed digest, including the old batch-wide index.
function legacyClaims(
  doc: ChecklistDoc,
  command: typeof Saved.Type | undefined,
  object: Digest | null,
  { task, conversation }: Pick<EntryLink, "task" | "conversation">,
) {
  const b =
    doc.batches.find((b) => b.task === task) ??
    doc.batches.find((b) => b.conversation === conversation);
  const linked = object
    ? doc.evidence.filter((e) => e.receipt === object).map((e) => e.claim)
    : decisions(doc, command && "op" in command ? command.op.command : undefined);
  return [...(b?.parts.map((p) => p.claim) ?? []), ...linked];
}
const readReceipt = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ receipt: Digest })),
);
function receipt(doc: ChecklistDoc, e: EntryRecord) {
  if (!ToolResultEntry.is(e)) return null;
  for (const msg of e.model ?? []) {
    if (msg.role !== "toolResult" || !["probe", "read"].includes(msg.toolName)) continue;
    for (const b of msg.content) {
      if (b.type !== "text") continue;
      const r = Option.getOrNull(readReceipt(b.text));
      if (r && doc.settledProbes.some((x) => x.object === r.receipt)) return r.receipt;
    }
  }
  return null;
}
export function affected(doc: ChecklistDoc, command: typeof Saved.Type | undefined) {
  if (command && "claims" in command) return command.claims;
  if (!command?.reply.ok) return [];
  const cmd = command.op.command;
  if (cmd.kind === "report") return cmd.decisions.map((d) => d.part.claim);
  return decisions(doc, cmd);
}
function decisions(doc: ChecklistDoc, cmd: Op["command"] | undefined) {
  if (cmd?.kind !== "finish" && cmd?.kind !== "update") return [];
  return [
    ...cmd.decide.map((d) => d.part.claim),
    ...doc.decisions.filter((d) => cmd.accept.includes(d.id)).map((d) => d.part.claim),
    ...(cmd.kind === "update" ? cmd.reopen.map((p) => p.claim) : []),
  ];
}

function resultDigest(entry: EntryRecord, call: string | null) {
  const message = entry.model?.find((m) => m.role === "toolResult" && m.toolCallId === call);
  const text = message?.role === "toolResult" && !message.isError ? message.content[0] : null;
  return text?.type === "text" ? hashBytes(new TextEncoder().encode(text.text)) : null;
}
function committed(
  doc: ChecklistDoc,
  entry: EntryRecord,
  link: Pick<EntryLink, "conversation" | "task" | "call">,
) {
  const { conversation, task, call } = link;
  const digest = assignmentDelivery(doc, entry)?.text ?? resultDigest(entry, call);
  const delivery = doc.deliveries?.find(
    (d) =>
      d.run === doc.run &&
      d.plan === doc.plan &&
      d.conversation === conversation &&
      d.task === task &&
      d.call === call &&
      d.text === digest,
  );
  const queries =
    doc.consultations?.filter(
      (q) =>
        q.run === doc.run &&
        q.plan === doc.plan &&
        q.conversation === conversation &&
        ((q.task === task && q.call === call) || delivery?.consultations.includes(q.id)),
    ) ?? [];
  return {
    details: provenance(doc, delivery, queries),
    claims: queries.flatMap((q) => q.claims.map((c) => c.claim)),
    selected: new Set(delivery?.consultations),
    refs: new Set(delivery?.refs),
    owner: delivery?.owner,
  };
}
function provenance(
  doc: ChecklistDoc,
  delivery: Delivery | undefined,
  queries: readonly Consultation[],
) {
  const details: { -readonly [K in keyof EntryLink]?: EntryLink[K] } = { run: doc.run };
  if (delivery) details.delivery = delivery.text;
  if (queries.length) {
    details.consultations = queries.map((q) => q.id);
    details.available = [...new Set(queries.map((q) => q.artifact))];
    const history = queries.find((q) => q.history)?.history;
    if (history) details.history = history;
    const nested = queries.flatMap((q) =>
      q.nestedTask !== null && q.innerCall
        ? [{ task: q.nestedTask, call: q.innerCall, consultation: q.id }]
        : [],
    );
    if (nested.length) details.nested = nested;
  }
  return details;
}
