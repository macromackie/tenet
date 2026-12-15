import { Effect, Schema } from "effect";
import type * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { decodeEvidence, Position, Text } from "./decode.ts";
import { invalid } from "./errors.ts";
import { Observation } from "./proof.ts";
import { Defect } from "./report.ts";

export const Model = Text.check(
  Schema.isPattern(/^[\w.-]+(?:[/:][\w.-]+)*$/u),
  Schema.makeFilter((id) => !/(^|[/:])sk-/iu.test(id)),
);
const Path = Text.check(
  Schema.makeFilter(
    (path) =>
      path.isWellFormed() &&
      !/^[A-Za-z]:|[\0\\]|(?:^|\/)(?:\.{1,2}|\.git|\.tenet)?(?:\/|$)/u.test(path),
  ),
);
const span = {
  side: Schema.Literals(["base", "head"]),
  path: Path,
  startLine: Position,
  startColumn: Position,
  endLine: Position,
  endColumn: Position,
  quote: Text.check(Schema.makeFilter((quote) => quote.isWellFormed())),
};

export const CitationSpan = Schema.Struct({ ...span, digest: Schema.optionalKey(K.Digest) }).check(
  Schema.makeFilter(
    (c) =>
      c.endLine > c.startLine ||
      (c.endLine === c.startLine && c.endColumn > c.startColumn) ||
      "Empty or reversed span",
  ),
);
export type CitationSpan = typeof CitationSpan.Type;

export function citationSpan(raw: unknown) {
  return decodeEvidence(CitationSpan, raw);
}

export const SemanticCitation = Schema.Struct({
  ...span,
  digest: K.Digest,
  imports: Schema.optionalKey(Schema.Struct({ path: Path, specifier: Text })),
}).check(
  Schema.makeFilter((c) => {
    const parts = c.quote.split(/\r\n?|\n/u);
    const endColumn = (parts.length === 1 ? c.startColumn : 1) + (parts.at(-1)?.length ?? 0);
    if (c.endLine !== c.startLine + parts.length - 1 || c.endColumn !== endColumn)
      return "Quote length does not match span";
    return !c.imports || c.quote.includes(c.imports.specifier) || "Uncited import";
  }),
);
export type SemanticCitation = typeof SemanticCitation.Type;

const Citations = Schema.Array(SemanticCitation).check(Schema.isMinLength(1));
export const SemanticChallenge = Schema.Struct({
  status: Schema.Literal("confirmed"),
  challengerModel: Model,
  defects: Schema.Array(Defect).check(Schema.isMinLength(1)),
  summary: Text,
  citations: Citations,
});
export type SemanticChallenge = typeof SemanticChallenge.Type;

export const SemanticSupport = Schema.Struct({
  citations: Citations,
  summary: Text,
  model: Model,
  promptDigest: K.Digest,
  challenge: Schema.optionalKey(SemanticChallenge),
});
export type SemanticSupport = typeof SemanticSupport.Type;

const SemanticObservation = Schema.Struct({ ...Observation.fields, support: SemanticSupport });

export function semanticDigest(value: C.Observation["support"]): C.Obligation["id"] {
  return K.fingerprint(value);
}

function primary(item: C.Obligation, c: SemanticCitation) {
  const side = item.cell.endsWith("/base") ? "base" : "head";
  const target = item.target || item.subject;
  if (side !== c.side) return false;
  if (target === "." || c.path === target) return true;
  return item.scope !== "file" && c.path.startsWith(target + "/");
}

function quotedLine(c: SemanticCitation, line: number) {
  if (line < c.startLine || line > c.endLine) return "";
  return c.quote.split(/\r\n?|\n/u)[line - c.startLine] ?? "";
}

export function coversDefect(
  item: C.Obligation,
  failure: C.Defect,
  citations: readonly SemanticCitation[],
) {
  const side = item.cell.endsWith("/base") ? "base" : "head";
  return citations.some((c) => {
    if (c.side !== side || c.path !== failure.path) return false;
    const offset = failure.column - (c.startLine === failure.line ? c.startColumn : 1);
    return offset >= 0 && offset < quotedLine(c, failure.line).length;
  });
}

const verifyOccurrence = Effect.fnUntraced(function* (
  item: C.Obligation,
  d: C.Defect,
  citations: readonly SemanticCitation[],
) {
  if (!coversDefect(item, d, citations)) return yield* invalid("Uncited defect");
  const targets = citations.filter((c) => primary(item, c));
  const side = item.cell.endsWith("/base") ? "base" : "head";
  const local = citations.filter((c) => c.side === side && c.path === d.path);
  const related = targets.some(
    (c) =>
      c.path === d.path ||
      c.imports?.path === d.path ||
      local.some((other) => other.imports?.path === c.path),
  );
  if (!related) return yield* invalid("Unrelated defect");
  const anchor = local.find((c) => c.startLine === d.line && c.quote === d.anchor);
  if (!anchor) return yield* invalid("Unverified defect anchor");
  if (local.some((c) => c.digest !== anchor.digest))
    return yield* invalid("Conflicting source digests");
  return anchor.digest;
});

function occurrence({ path, line, column, anchor, code }: C.Defect) {
  return K.fingerprint({ path, line, column, anchor, code });
}

const verifyChallenge = Effect.fnUntraced(function* (
  item: C.Obligation,
  failures: readonly C.Defect[],
  value: SemanticSupport,
) {
  const { challenge } = value;
  if (!challenge) return yield* invalid("Missing independent confirmation");
  if (challenge.defects.length !== failures.length)
    return yield* invalid("Mismatched confirmations");
  const seen = new Set<K.Digest>();
  for (const [i, d] of failures.entries()) {
    const other = challenge.defects[i];
    const identity = occurrence(d);
    if (!other || occurrence(other) !== identity)
      return yield* invalid("Different defect occurrence");
    if (seen.has(identity)) return yield* invalid("Duplicate confirmation");
    seen.add(identity);
    const source = yield* verifyOccurrence(item, d, value.citations);
    const confirmation = yield* verifyOccurrence(item, other, challenge.citations);
    if (source !== confirmation) return yield* invalid("Different sources");
  }
});

export const semanticObservation = Effect.fn("tenet.evidence.semanticObservation")(function* (
  raw: unknown,
  item: C.Obligation,
) {
  const observation = yield* decodeEvidence(SemanticObservation, raw);
  const { id, support, failures, gap } = observation;
  if (item.binding.kind !== "semantic" || id !== item.id)
    return yield* invalid("Wrong semantic obligation");
  if (!support.citations.some((c) => primary(item, c)))
    return yield* invalid("Missing primary citation");
  if (failures.length) yield* verifyChallenge(item, failures, support);
  else if (gap !== null || support.challenge)
    return yield* invalid("Unsupported semantic clearance");
  return observation;
});
