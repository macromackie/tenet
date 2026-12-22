import type { Context } from "@earendil-works/chord/context";
import { Schema as S } from "effect";
import { copyJson } from "@earendil-works/chord/json";
import type { ToolExecutionResult, ToolExecutionApi } from "@earendil-works/pi-durable";
import { Digest, Path } from "../../snapshot/index.ts";
import { Side } from "../../contracts/index.ts";
import {
  Decision,
  Part,
  Claim,
  SearchSpec,
  type Batch,
  type ChecklistDoc,
  type ReviewJob,
} from "../../check/index.ts";
import type { Location } from "../../tools/index.ts";
import { boundary } from "./ranges.ts";
import { redact } from "./review-errors.ts";
export type Failures = Record<
  string,
  { reason: string; claims: Digest[]; proposal: string | null }
>;
export type Call = {
  failures?: Failures | undefined;
  job: ReviewJob;
  api: ToolExecutionApi;
  context: Context;
  batch: Batch | undefined;
  doc: ChecklistDoc;
};

export function liveBatch(batch: Batch) {
  return batch.status === "assigned" || batch.status === "reported";
}

const text = S.NonEmptyString;
const position = S.Natural.check(S.isGreaterThan(0));
const cursor = S.optionalKey(S.Natural);
export const Page = S.Struct({
  state: S.optionalKey(Claim.fields.state),
  receiptCursor: cursor,
  cursor,
});
export const ClaimRef = S.Union([S.String.check(S.isPattern(/^C[1-9]\d*$/u)), Digest]);
const Target = S.Union([S.String.check(S.isPattern(/^P[1-9]\d*$/u)), Digest]);
const ToolPart = S.Struct({ ...Part.fields, claim: ClaimRef });
const search = SearchSpec.fields;
export const Search = S.Struct({
  claim: ClaimRef,
  side: Side,
  term: search.term,
  terms: search.terms,
  mode: search.mode,
  scope: search.scope,
  glob: search.glob,
  context: search.context,
  cursor,
}).check(
  S.makeFilter(
    (input) =>
      S.is(SearchSpec)(input) ||
      "Use exactly one of term or terms. Only literal mode accepts terms.",
  ),
);
export const ReadResult = S.Struct({
  handle: text,
  cursor: S.optionalKey(text),
  limit: S.optionalKey(position.check(S.isLessThanOrEqualTo(12000))),
  search: S.optionalKey(text.check(S.isMaxLength(256))),
});
const targets = S.NonEmptyArray(Target).check(S.isUnique());
export const Probe = S.Union([
  S.Struct({ target: Target, wait: S.Boolean }),
  S.Struct({ targets, wait: S.Boolean }),
  S.Struct({ pending: S.Literal(true), wait: S.Boolean }),
]);
export const ProbeObject = S.Struct({
  target: S.optionalKey(Target),
  targets: S.optionalKey(targets),
  pending: S.optionalKey(S.Literal(true)),
  wait: S.Boolean,
});
export const GraphOp = S.Literals([
  "facts",
  "imports",
  "reverse",
  "references",
  "implementations",
  "owner",
  "components",
  "runtimeComponents",
  "orderedComponents",
  "linked",
  "packages",
  "role",
  "metrics",
  "operations",
  "search",
  "closure",
  "source",
]);
const read = { claim: ClaimRef, side: S.optionalKey(Side), cursor };
const lines = { startLine: S.optionalKey(position), endLine: S.optionalKey(position) };
const all = S.optionalKey(S.Boolean);
export const Policy = S.Struct({ ...read, ...lines, path: S.optionalKey(Path), all });
export const Read = S.Union([
  S.Struct({ ...read, kind: S.Literal("file"), path: Path, ...lines }),
  S.Struct({ ...Policy.fields, kind: S.Literal("policy") }),
  S.Struct({ ...read, kind: S.Literal("graph"), op: GraphOp, input: text }),
  S.Struct({
    ...read,
    kind: S.Literal("diff"),
    path: S.optionalKey(Path),
    from: S.optionalKey(S.Literals(["base", "previous"])),
  }),
  S.Struct({ ...read, kind: S.Literal("probe"), input: Target }),
  S.Struct({ claim: ClaimRef, kind: S.Literal("subjects"), cursor }),
]);
export const ReadObject = S.Struct({
  all,
  ...read,
  ...lines,
  kind: S.Literals(["file", "policy", "graph", "diff", "probe", "subjects"]),
  op: S.optionalKey(GraphOp),
  input: S.optionalKey(text),
  path: S.optionalKey(Path),
  from: S.optionalKey(S.Literals(["base", "previous"])),
});
const effort = S.optionalKey(S.Literals(["low", "medium", "high"]));
export const Delegate = S.Union([
  S.Struct({ claims: S.NonEmptyArray(ClaimRef), effort }),
  S.Struct({ parts: S.NonEmptyArray(ToolPart), effort }),
  S.Struct({ proposal: text, effort }),
]);
const assignment = {
  claims: S.optionalKey(S.NonEmptyArray(ClaimRef)),
  parts: S.optionalKey(S.NonEmptyArray(ToolPart)),
  proposal: S.optionalKey(text),
};
export const DispatchObject = S.Struct({ ...assignment, effort });
export const DispatchResult = S.Struct({ errors: S.Array(S.String) });
export const PinnedDelegate = S.Struct({
  ...assignment,
  selection: S.optionalKey(S.Literal("pending-semantic")),
  rows: S.optionalKey(S.NonEmptyArray(S.NonEmptyString)),
  partition: S.optionalKey(S.Literals(["claim", "auto"])),
  probes: S.optionalKey(S.Literal("start-required")),
  confirmation: S.optionalKey(S.Literal("on-proposal")),
});
export const DelegateRequest = S.Struct({ ...PinnedDelegate.fields, effort });
const quote = {
  startLine: S.optionalKey(position),
  startColumn: S.optionalKey(position),
  endLine: S.optionalKey(position),
  endColumn: S.optionalKey(position),
  quote: text,
};
const quoted = S.Union([
  S.Struct({ ref: text, ...quote }),
  S.Struct({ path: Path, side: Side, ...quote }),
]);
const citation = S.Union([
  quoted,
  S.Struct({ ref: text, startLine: position, endLine: S.optionalKey(position) }),
]);
export function parseRef(input: string | typeof citation.Type) {
  if (typeof input !== "string") return input;
  const match = /^(E\d+):L([1-9]\d*)(?:-L([1-9]\d*))?$/u.exec(input);
  if (!match?.[1]) return input;
  return { ref: match[1], startLine: Number(match[2]), endLine: Number(match[3] ?? match[2]) };
}
export function* quoteMatches({
  text,
  base,
  span,
}: {
  text: string;
  base: Location;
  span: typeof quoted.Type;
}) {
  const { quote } = span;
  if (!quote.length) return;
  const rows = quote.split("\n");
  let { line, column } = base;
  let cursor = 0;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    if (!boundary(text, at) || !boundary(text, at + quote.length)) continue;
    while (cursor < at) {
      if (text[cursor++] === "\n") {
        line++;
        column = 1;
      } else column++;
    }
    const endColumn = rows.length === 1 ? column + quote.length : 1 + (rows.at(-1)?.length ?? 0);
    yield { path: base.path, line, column, endLine: line + rows.length - 1, endColumn };
  }
}
const { reason, counterexample, receipts, defects } = Decision.fields;
export const Input = S.Struct({
  claim: S.optionalKey(ClaimRef),
  part: S.optionalKey(ToolPart),
  outcome: S.Literals(["pass", "proposeFailure", "inconclusive"]),
  reason,
  counterexample: S.optionalKey(counterexample),
  equivalence: Decision.fields.equivalence,
  refs: S.optionalKey(S.Array(S.Union([text, citation]))),
  receipts: S.optionalKey(receipts),
  defects: S.optionalKey(defects),
});
export const Report = S.Struct({
  batch: text,
  decisions: S.NonEmptyArray(Input),
  final: S.Boolean,
});
export const Finish = S.Struct({
  accept: S.optionalKey(S.Array(text)),
  acceptAll: S.optionalKey(S.Boolean),
  decide: S.optionalKey(S.Array(Input)),
});
export const Update = S.Struct({
  ...Finish.fields,
  reopen: S.optionalKey(S.Array(S.Union([ClaimRef, ToolPart]))),
});
export const deliveryLimit = 16384;
export function envelope(data: object, refs: readonly string[]) {
  return JSON.stringify({ complete: true, truncated: false, next: null, gaps: [], refs, ...data });
}
export function result(
  data: object,
  refs: readonly string[] = [],
  terminate = false,
): ToolExecutionResult {
  const content = redact(envelope(data, refs));
  const output =
    Buffer.byteLength(content) <= deliveryLimit
      ? content
      : JSON.stringify({
          complete: false,
          truncated: true,
          next: null,
          gaps: ["Narrow the request"],
          refs: [],
        });
  const response: ToolExecutionResult = {
    output: [{ type: "text", text: output }],
    details: copyJson({ refs: output === content ? refs : [] }),
  };
  return terminate ? { ...response, control: { terminate: true } } : response;
}
export function page<T>(items: readonly T[], cursor = 0, max = 50, bytes = 12000) {
  const selected: T[] = [];
  let size = 0;
  for (const item of items.slice(cursor, cursor + max)) {
    size += Buffer.byteLength(JSON.stringify(item)) + 1;
    if (size > bytes) break;
    selected.push(item);
  }
  const end = cursor + selected.length;
  const next = continuation(cursor, end, items.length);
  const gaps = invalidPage(cursor, end, items.length) ? ["Invalid cursor or oversized item"] : [];
  return {
    items: selected,
    next,
    gaps,
    complete: next === null && !gaps.length,
    truncated: next !== null || !!gaps.length,
  };
}

function invalidPage(cursor: number, end: number, length: number) {
  return cursor > length || (end === cursor && length > cursor);
}
function continuation(cursor: number, end: number, length: number) {
  return end < length && end > cursor ? end : null;
}

export function slice(text: string, cursor = 0) {
  const chars = Array.from(text);
  let count = 0;
  const out = [];
  for (const ch of chars.slice(cursor, cursor + 8000)) {
    count += Buffer.byteLength(JSON.stringify(ch)) - 2;
    if (count > 10000) break;
    out.push(ch);
  }
  const next = cursor + out.length < chars.length ? cursor + out.length : null;
  return { text: out.join(""), truncated: next !== null, next, complete: next === null };
}
