import { Effect, Schema as S } from "effect";
import { bytes, decode, problem } from "../../check/index.ts";
import type { Consultation } from "../../check/index.ts";
import { fingerprint } from "../../snapshot/index.ts";
import type { Call } from "../journal/protocol.ts";
import { redact } from "../journal/review-errors.ts";
import { boundary, numbered, portion, coverage } from "../journal/ranges.ts";
import { load, render, retain, type Query, type Parent, type LogicalResult } from "./results.ts";
import { commit, type Page } from "./deliver-result.ts";

function candidates(q: Consultation, page: Page, at: number) {
  const texts = page.pieces.map((p) => p.range.text);
  if (!texts.length && (q.kind === "graph" || q.search?.mode === "glob"))
    texts.push(new TextDecoder().decode(bytes(page.data)));
  const items = texts.map((text, i) => ({ id: fingerprint([q.id, at, i]), text }));
  return { items, complete: page.data.complete };
}
export const consult = Effect.fn("tenet.review.nested")(function* (
  c: Call,
  query: Query,
  result: LogicalResult,
  parent: Parent,
) {
  if (c.batch?.proposal !== null || !["file", "graph", "search"].includes(query.kind))
    return yield* problem("Forbidden nested operation");
  const q = yield* retain(c, query, result, parent);
  const at = q.cursor ?? 0;
  return candidates(q, render(q, result, at), at);
});
const Selection = S.Struct({
  key: S.NonEmptyString,
  id: S.NonEmptyString,
  start: S.Natural,
  end: S.Natural,
  nestedTask: S.Natural,
  text: S.NonEmptyString,
});
type Selection = typeof Selection.Type;
export const deliver = Effect.fn("tenet.review.select")(function* ({
  call: c,
  selection,
}: {
  call: Call;
  selection: Selection;
}) {
  const input = yield* decode(Selection, selection);
  const q = nested(c, input);
  if (!q || c.batch?.proposal !== null) return yield* problem("Missing consultation");
  const value = yield* load(c, q);
  const at = q.cursor ?? 0;
  const page = render(q, value, at);
  const { items } = candidates(q, page, at);
  const index = items.findIndex((x) => x.id === input.id);
  const piece = page.pieces[index];
  if (!piece) return yield* information(c, q, page, items[index]?.text, input);
  const part = portion(piece.range, input.start, input.end);
  if (!part || part.text !== input.text || redact(part.text) !== part.text)
    return yield* problem("Divergent selection");
  const chosen = { range: part, consultation: q, coverage: coverage(part, 0, part.text.length) };
  const data = {
    text: numbered(part),
    location: part.location,
    complete: page.data.complete,
    truncated: false,
    next: null,
    gaps: page.data.gaps,
  };
  return yield* commit(c, q, { data, pieces: [chosen] }, input, "codemode");
});

const information = Effect.fnUntraced(function* (
  c: Call,
  q: Consultation,
  page: Page,
  raw: string | undefined,
  input: Selection,
) {
  if (
    !raw ||
    !boundary(raw, input.start) ||
    !boundary(raw, input.end) ||
    raw.slice(input.start, input.end) !== input.text
  )
    return yield* problem("Divergent selection");
  const data = {
    text: raw.slice(input.start, input.end),
    complete: page.data.complete,
    gaps: page.data.gaps,
    truncated: false,
    next: null,
  };
  return yield* commit(c, q, { data, pieces: [] }, input, "codemode");
});

function nested(c: Call, input: Selection) {
  return c.doc.consultations?.find(
    (x) =>
      x.task === c.api.taskId &&
      x.call === c.api.callId &&
      x.nestedTask === input.nestedTask &&
      x.innerCall === c.api.callId + "/" + input.key,
  );
}
