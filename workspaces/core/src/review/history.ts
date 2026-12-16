import { Effect, Schema as S } from "effect";
import {
  defineTool,
  ROOT_CONVERSATION_ID,
  type EntryRecord,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { artifactText, probeLinks, readReceipt, outputs } from "./receipts.ts";
import { Digest } from "../snapshot/index.ts";
import {
  type CheckError,
  decode,
  problem,
  type HistoryCitation,
  type EntryLink,
} from "../check/index.ts";
import type { History } from "./archive.ts";
export { load, type History } from "./archive.ts";
import { parameters } from "./declarations.ts";
import { handle, resolve } from "./handles.ts";
import { ClaimRef, page, result, slice } from "./protocol.ts";
import { redact } from "./errors.ts";
const common = { run: S.NonEmptyString, cursor: S.optionalKey(S.Natural) };
const filter = {
  ...common,
  claim: S.optionalKey(ClaimRef),
  conversation: S.optionalKey(S.Natural),
};
const List = S.Struct({ ...filter, row: S.optionalKey(S.NonEmptyString) });
const Search = S.Struct({ ...filter, term: S.NonEmptyString });
const Read = S.Struct({
  ...common,
  conversation: S.optionalKey(S.Natural),
  entry: S.optionalKey(S.Natural),
  call: S.optionalKey(S.NonEmptyString),
  observation: S.optionalKey(S.NonEmptyString),
  receipt: S.optionalKey(Digest),
  artifact: S.optionalKey(Digest),
});
export function cite(history: History, link: EntryLink, finding: string | null): HistoryCitation {
  const { worker, conversation, entry, call, artifact } = link;
  const e = history.doc.evidence.find(
    (x) =>
      !x.origin &&
      x.id === link.observation &&
      x.conversation === conversation &&
      x.call === call &&
      x.excerpt === artifact,
  );
  return {
    run: history.doc.run,
    worker,
    conversation,
    entry,
    call,
    artifact,
    finding,
    location: e?.location ?? null,
  };
}
export function label(c: HistoryCitation) {
  const l = c.location;
  const parts = [c.run + (c.finding ? "/" + c.finding : "")];
  if (c.worker) parts.push("worker " + c.worker);
  if (c.entry !== null) parts.push("entry " + c.entry);
  if (l) parts.push(l.path + ":" + l.line + "–" + l.endLine);
  else if (c.artifact) parts.push(c.artifact);
  return parts.join(" · ");
}
function content(e: EntryRecord, call: string | null = null) {
  const message = e.model?.find((m) => m.role === "toolResult" && m.toolCallId === call);
  if (message?.role === "toolResult")
    return redact(message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n"));
  if (call && e.model?.some((m) => m.role === "assistant")) {
    const tools = e.model.flatMap((m) =>
      m.role === "assistant" ? m.content.filter((b) => b.type === "toolCall" && b.id === call) : [],
    );
    return redact(JSON.stringify(tools));
  }
  return redact(
    JSON.stringify(e, (key, v: unknown) =>
      key === "thinking" || key === "thinkingSignature" ? undefined : v,
    ),
  );
}
function hasEntry(input: typeof Read.Type) {
  return (
    input.entry !== undefined || input.conversation !== undefined || input.call || input.observation
  );
}
const run = Effect.fn("tenet.review.historyTool")(function* (
  histories: History[],
  finding: string | null,
  viewed: Map<string, HistoryCitation>,
  name: string,
  raw: unknown,
) {
  if (name === "history_read") {
    const input = yield* decode(Read, raw);
    const h = histories.find((h) => h.doc.run === input.run);
    if (!h) return yield* problem("Run outside verified history");
    const focus = h === histories[0] ? finding : null;
    if (input.receipt) {
      if (hasEntry(input))
        return yield* problem("Read a receipt or a conversation entry separately");
      return yield* readReceipt(h, input.receipt, input, viewed, focus);
    }
    return yield* read(h, input, viewed, focus);
  }
  const input = name === "history_search" ? yield* decode(Search, raw) : yield* decode(List, raw);
  const h = histories.find((h) => h.doc.run === input.run);
  if (!h) return yield* problem("Run outside verified history");
  return yield* search(h, input);
});
type Bind = (
  api: ToolExecutionApi,
  context: import("@earendil-works/chord/context").Context,
  name: string,
  raw: unknown,
  output: ToolExecutionResult,
) => Effect.Effect<void, CheckError>;
export function historyTools(histories: History[], finding: string | null, bind?: Bind) {
  const viewed = new Map<string, HistoryCitation>();
  function tool(name: string, description: string, schema: S.Constraint): ToolRegistration {
    return defineTool({
      name,
      description,
      parameters: parameters(schema),
      replay: "safe",
      callers: ["model"],
      executionMode: "parallel",
      execute(raw, api, context) {
        const action =
          bind && api.conversationId !== ROOT_CONVERSATION_ID
            ? Effect.fail(problem("Coordinator only"))
            : run(histories, finding, viewed, name, raw);
        return Effect.runPromise(
          action.pipe(
            Effect.tap((output) => (bind ? bind(api, context, name, raw, output) : Effect.void)),
            Effect.catch((e) => Effect.succeed(result({ gaps: [e.message], complete: false }))),
          ),
          { signal: context.abortSignal },
        );
      },
    });
  }
  const list = [
    tool("history_list", "List archived conversation entries and calls.", List),
    tool(
      "history_read",
      "Read by conversation and entry (optional call, observation or artifact), or by receipt digest for diagnostics and output artifacts.",
      Read,
    ),
    tool("history_search", "Literal search through history including compacted entries.", Search),
  ];
  return { list, viewed };
}

function available(citation: HistoryCitation, artifact: Digest): HistoryCitation {
  return {
    ...citation,
    worker: null,
    entry: null,
    conversation: null,
    call: null,
    location: null,
    artifact,
  };
}
const read = Effect.fnUntraced(function* (
  h: History,
  input: typeof Read.Type,
  viewed: Map<string, HistoryCitation>,
  finding: string | null,
) {
  const links = h.archive.links.filter(
    (l) =>
      l.entry === input.entry &&
      l.conversation === input.conversation &&
      (!input.call || l.call === input.call) &&
      (!input.observation || l.observation === input.observation),
  );
  const row = h.index.get(input.conversation + "/" + input.entry);
  const candidates = links.filter((l) => !input.artifact || related(h, l).includes(input.artifact));
  const link = candidates[0];
  if (!link || !row) return yield* problem("Unknown entry or artifact");
  if (
    candidates.some(
      (l) =>
        l.call !== link.call ||
        (!input.artifact && (l.artifact !== link.artifact || l.observation !== link.observation)),
    )
  )
    return yield* problem("Select a call or observation from history_list");
  const artifacts = related(h, link);
  const text = input.artifact ? yield* artifactText(h, input.artifact) : content(row, link.call);
  if (input.cursor && input.cursor >= Array.from(text).length)
    return yield* problem("Invalid cursor");
  const handle = "H" + (viewed.size + 1);
  const citation = cite(h, link, selectedFinding(h, link, finding));
  viewed.set(handle, input.artifact ? available(citation, input.artifact) : citation);
  return result({
    handle,
    artifacts,
    source: input.artifact ? "available artifact" : sourceOf(link),
    ...slice(text, input.cursor),
  });
});
const filterClaim = Effect.fnUntraced(function* (h: History, ref?: string) {
  if (!ref) return;
  const claim = resolve(h.doc.claims, ref);
  if (!claim) return yield* problem("Unknown claim");
  return claim;
});
function applicable(
  link: EntryLink,
  claim: Digest | undefined,
  input: typeof Search.Type | typeof List.Type,
) {
  if (input.conversation !== undefined && link.conversation !== input.conversation) return false;
  if (claim && !link.claims.includes(claim)) return false;
  return !("row" in input && input.row && !link.rows.includes(input.row));
}
const search = Effect.fnUntraced(function* (
  h: History,
  input: typeof Search.Type | typeof List.Type,
) {
  const matches = [];
  const claim = yield* filterClaim(h, input.claim);
  if (input.conversation === undefined)
    matches.push(
      ...(yield* probeLinks(
        h,
        claim?.id,
        "row" in input ? input.row : undefined,
        "term" in input ? input.term : undefined,
      )),
    );
  for (const link of h.archive.links) {
    if (!applicable(link, claim?.id, input)) continue;
    const source = "term" in input ? yield* contains(h, link, input.term) : sourceOf(link);
    if (!source) continue;
    const location = deliveredLocation(h, link, source);
    matches.push({
      ...link,
      source,
      location,
      claims: link.claims.map((id) => handle(h.doc.claims, id)),
    });
  }
  return result(page(matches, input.cursor));
});

function deliveredLocation(h: History, link: EntryLink, source: string) {
  return source === "delivered excerpt" ? cite(h, link, null).location : null;
}
function sourceOf(link: EntryLink) {
  return link.observation || link.delivery ? "delivered excerpt" : "recorded entry";
}
const contains = Effect.fnUntraced(function* (h: History, link: EntryLink, term: string) {
  const row = h.index.get(link.conversation + "/" + link.entry);
  if (row && content(row, link.call).includes(term)) return sourceOf(link);
  for (const digest of related(h, link)) {
    const text = yield* artifactText(h, digest);
    if (text.includes(term)) return "available artifact";
  }
  return false;
});
function related(h: History, link: EntryLink) {
  const digests = new Set(link.available);
  if (link.artifact) {
    digests.add(link.artifact);
    const receipt = h.receipts.get(link.artifact);
    if (receipt) for (const id of outputs(receipt)) digests.add(id);
  }
  return [...digests];
}
function selectedFinding(h: History, link: EntryLink, finding: string | null) {
  const selected = h.doc.findings.find((f) => f.id === finding);
  if (!selected) return null;
  if (link.observation) return selected.evidence.includes(link.observation) ? finding : null;
  if (link.artifact && selected.confirmedBy.includes(link.artifact)) return finding;
  return h.doc.evidence.some(
    (e) =>
      selected.evidence.includes(e.id) &&
      !e.origin &&
      e.call === link.call &&
      e.conversation === link.conversation &&
      e.excerpt === link.artifact,
  )
    ? finding
    : null;
}
