import { claimById, evidenceById } from "../journal/checklist-index.ts";
import { objectBatch } from "./artifacts.ts";
import { committed } from "../journal/assignment-entry.ts";
import { Effect } from "effect";
import {
  operation,
  problem,
  type Part,
  type Op,
  type Evidence,
  type Decision,
  type Claim,
} from "../../check/index.ts";
import type { Location } from "../../tools/index.ts";
import { fingerprint, hashBytes, type Json } from "../../snapshot/index.ts";
import { submit } from "../journal/pi-document.ts";
import { redact } from "../journal/review-errors.ts";
import { select, current } from "../journal/claim-parts.ts";
import { parseRef, quoteMatches, type Call, type Input } from "../journal/protocol.ts";

type OperationInput = { c: Call; command: Op["command"]; request: Json; step?: string };
export function op({ c, command, request, step = command.kind }: OperationInput) {
  const { api, batch } = c;
  // The reducer binds the owner task. Each actual tool invocation also has its own task ID.
  return operation(
    c.doc.run,
    {
      actor: batch?.role ?? "root",
      conversation: api.conversationId,
      task: batch?.task ?? api.taskId,
      callId: api.callId,
      atMs: api.now(),
      step: [step, api.taskId],
    },
    command,
    request,
  );
}
type Span = Exclude<NonNullable<typeof Input.Type.refs>[number], string>;
type CitationInput = { c: Call; part: Part; span: Span };
type Match = { source: Evidence; location: Location; quote: string };
type ObservationInput = Match & { c: Call; part: Part; claim: Claim };

function provenance({ source, part, c }: ObservationInput) {
  return {
    parent: source.parent ?? source.id,
    attempt: part.attempt,
    ...(source.consultation ? { consultation: source.consultation } : {}),
    kind: source.kind === "search" ? ("file" as const) : source.kind,
    side: source.side,
    source: source.source,
    conversation: c.api.conversationId,
    task: c.batch?.task ?? c.api.taskId,
    call: source.call ?? c.api.callId,
    truncated: source.truncated || !!source.range?.start,
  };
}
const observe = Effect.fn("tenet.review.observe")(function* (input: ObservationInput) {
  const { c, claim, part, source, location, quote } = input;
  const excerpt = hashBytes(new TextEncoder().encode(quote));
  const evidence: Evidence = {
    ...provenance(input),
    id: "pending",
    claim: claim.id,
    cell: claim.cell,
    location,
    excerpt,
    receipt: null,
    origin: null,
  };
  const step = ["span", part.claim, source.id, location.line, location.column, excerpt].join("/");
  const command: Op["command"] = { kind: "observe", evidence: [evidence] };
  const result = yield* submit(
    c,
    op({ c, command, request: { ref: source.id, location, quote }, step }),
  );
  const id = result.reply.ids[0];
  if (!result.reply.ok || !id)
    return yield* problem(result.reply.errors.join(", ") || "No observation");
  c.doc = result.doc;
  return id;
});
function visible({ c, part, span, e }: CitationInput & { e: Evidence }) {
  if (!e.consultation || e.origin || e.conversation !== c.api.conversationId) return false;
  if ("ref" in span) {
    if (e.id !== span.ref) return false;
  } else if (e.parent || e.location?.path !== span.path || e.side !== span.side) return false;
  return assigned({ c, part, source: e });
}
function assigned({ c, part, source }: Pick<ObservationInput, "c" | "part" | "source">) {
  const owner = claimById(c.doc, source.claim);
  if (!owner || source.attempt !== owner.attempt) return false;
  return (
    source.claim === part.claim ||
    (c.batch?.proposal === null &&
      source.task === c.batch.task &&
      c.batch.parts.some((p) => p.claim === source.claim))
  );
}
function lineMatch(
  source: Evidence,
  text: string,
  span: Exclude<Span, { quote: string }>,
): Match | undefined {
  const base = source.location;
  const { startLine, endLine = startLine } = span;
  if (!base || source.parent || startLine > endLine) return;
  const first = base.line + Number(base.column !== 1);
  const lastComplete = base.endLine - Number(source.truncated);
  if (startLine < first || endLine > lastComplete) return;
  const rows = text.split("\n").slice(startLine - base.line, endLine - base.line + 1);
  const last = rows.at(-1);
  const quote = rows.join("\n");
  if (last === undefined || !quote.trim()) return;
  const location = {
    path: base.path,
    line: startLine,
    column: 1,
    endLine,
    endColumn: last.length + 1,
  };
  return { source, location, quote };
}
function candidatesFor(c: Call, span: Span) {
  if (!("ref" in span)) return c.doc.evidence;
  const ref = evidenceById(c.doc, span.ref);
  return ref ? [ref] : [];
}
const resolveSpan = Effect.fn("tenet.review.subspan")(function* (input: CitationInput) {
  const { c, span } = input;
  const matches = new Map<string, Match>();
  for (const source of candidatesFor(c, span)) {
    if (!source.location || !visible({ ...input, e: source })) continue;
    const bytes = yield* c.job.store.get(source.excerpt);
    if (hashBytes(bytes) !== source.excerpt) return yield* problem("Damaged excerpt");
    const text = new TextDecoder("utf8", { ignoreBOM: true }).decode(bytes);
    if (!("quote" in span)) {
      const hit = lineMatch(source, text, span);
      if (hit) return hit;
      const { line, endLine } = source.location;
      return yield* problem(
        "Invalid citation range L" +
          span.startLine +
          "-L" +
          (span.endLine ?? span.startLine) +
          ". " +
          span.ref +
          " covers L" +
          line +
          "-L" +
          endLine +
          ". Select complete delivered lines in ascending order or use {ref,quote}.",
      );
    }
    for (const location of quoteMatches({ text, base: source.location, span })) {
      const key = location.line + "/" + location.column;
      matches.set(key, { source, location, quote: span.quote });
    }
  }
  if (!("quote" in span))
    return yield* problem("No delivered lines for " + span.ref + ". Read the range first.");
  return yield* uniqueQuote([...matches.values()], span);
});
const uniqueQuote = Effect.fnUntraced(function* (
  all: Match[],
  span: Extract<Span, { quote: string }>,
) {
  const options = all.length > 1 ? all.filter((m) => m.location.line === span.startLine) : all;
  if (options.length !== 1 || !options[0])
    return yield* problem(
      "Missing or ambiguous delivered quote in " +
        ("ref" in span ? span.ref : span.path) +
        ". Use E1:L37-L42 or {ref,quote,startLine} without line prefixes.",
    );
  return options[0];
});
const selection = Effect.fnUntraced(function* (c: Call, d: typeof Input.Type) {
  const target = d.claim ?? d.part;
  if (!target || (d.claim && d.part)) return yield* problem("Supply claim or part");
  const part = select(c.job, c.doc, target, c.batch);
  if (!part) return yield* problem("Unknown or unassigned claim");
  return part;
});
const evidence = Effect.fnUntraced(function* (
  c: Call,
  part: Part,
  items: readonly (string | Match)[],
) {
  const refs: string[] = [];
  let selected = c.batch ? part : current(c.doc, part);
  for (const ref of items) {
    if (typeof ref === "string") {
      refs.push(ref);
      continue;
    }
    const before = claimById(c.doc, part.claim);
    if (!c.batch && before?.version !== selected.version) return yield* problem("Stale part");
    if (!before) return yield* problem("Unknown claim");
    refs.push(yield* observe({ c, part: selected, claim: before, ...ref }));
    const after = claimById(c.doc, part.claim);
    if (!c.batch && after) selected = { ...selected, version: after.version };
  }
  return { part: selected, refs };
});
function anchored({
  items,
  defect,
}: {
  items: readonly (string | Match)[];
  defect: Decision["defects"][number];
}) {
  const anchors = items.filter(
    (item): item is Match =>
      typeof item !== "string" &&
      item.quote === defect.anchor &&
      item.location.path === defect.location?.path,
  );
  const [match] = anchors;
  return match && anchors.length === 1 ? { ...defect, location: match.location } : defect;
}
type Proposal = typeof Input.Type;
function issue(d: Proposal) {
  return (e: { message: string; code: string }) =>
    problem((d.claim ?? d.part?.claim ?? "Decision") + " — " + e.message, e.code);
}
const prepare = Effect.fnUntraced(function* (c: Call, d: Proposal) {
  const part = yield* selection(c, d);
  const items: (string | Match)[] = [];
  const ids = [];
  for (const input of d.refs ?? []) {
    const span = parseRef(input);
    if (typeof span === "string" && !/^E\d+$/u.test(span))
      return yield* problem("Expected a delivered E ref, E1:L37-L42 or {ref,quote}");
    const item = typeof span === "string" ? span : yield* resolveSpan({ c, part, span });
    ids.push(typeof item === "string" ? item : item.source.id);
    items.push(item);
  }
  yield* committed(c, ids);
  const defects = (d.defects ?? []).map((defect) => anchored({ items, defect }));
  for (const defect of defects) {
    const hash = hashBytes(new TextEncoder().encode(defect.anchor));
    const exact = items.some((item) => {
      if (typeof item !== "string")
        return (
          item.quote === defect.anchor &&
          fingerprint(item.location) === fingerprint(defect.location)
        );
      const e = evidenceById(c.doc, item);
      return e?.excerpt === hash && fingerprint(e.location) === fingerprint(defect.location);
    });
    if (!exact)
      return yield* problem(
        "Defect anchor must equal one cited span at its path. Add {ref,quote} with the exact anchor or E1:L37 for a whole line. Omit line prefixes.",
      );
  }
  return { part, d, items, defects };
});
type Prepared = Effect.Success<ReturnType<typeof prepare>>;
const saveQuotes = Effect.fnUntraced(function* (c: Call, prepared: Prepared[]) {
  const objects = objectBatch();
  const quotes = new Set<string>();
  for (const { items, d } of prepared) {
    for (const item of items) {
      if (typeof item === "string" || quotes.has(item.quote)) continue;
      if (redact(item.quote) !== item.quote)
        return yield* issue(d)(problem("Sensitive evidence withheld"));
      objects.text(item.quote);
      quotes.add(item.quote);
    }
  }
  if (quotes.size) yield* objects.flush(c.job.store);
});
export const decisions = Effect.fn("tenet.review.decisions")(function* (
  c: Call,
  inputs: readonly Proposal[],
) {
  const prepared = yield* Effect.forEach(inputs, (d) =>
    prepare(c, d).pipe(Effect.mapError(issue(d))),
  );
  yield* saveQuotes(c, prepared);
  const result: Decision[] = [];
  for (const { part, d, items, defects } of prepared) {
    result.push({
      ...(yield* evidence(c, part, items).pipe(Effect.mapError(issue(d)))),
      outcome: d.outcome,
      reason: d.reason,
      receipts: d.receipts ?? [],
      counterexample: d.counterexample ?? null,
      ...(d.equivalence ? { equivalence: d.equivalence } : {}),
      defects,
      proposal: c.batch ? c.batch.proposal : null,
      id: "pending",
      worker: "pending",
    });
  }
  return result;
});
