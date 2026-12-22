import { fingerprint, hashBytes } from "../../snapshot/index.ts";
import type { Diagnostic } from "../../tools/index.ts";
import type { Decision, Evidence, Proposal } from "./evidence-records.ts";

export function occurrence(d: Diagnostic) {
  return fingerprint([d.location, d.subject, d.code, d.anchor.trim().replace(/\s+/gu, " ")]);
}

export function locus(d: Diagnostic): NonNullable<Proposal["locus"]> {
  const subject = d.subject.trim().replace(/\s+/gu, " ").toLowerCase();
  if (!d.location) return { path: null, subject, code: d.code };
  const { path, line, endLine } = d.location;
  return { path, line, endLine, subject, code: d.code };
}

type Challenge = {
  proposal: Proposal;
  prior: Decision;
  answer: Decision;
  evidence: readonly Evidence[];
};
export function corroboration(challenge: Challenge) {
  const { proposal, prior, answer } = challenge;
  if (prior.part.claim !== proposal.claim || answer.part.claim !== proposal.claim) return;
  const original = prior.defects.find((d) => occurrence(d) === proposal.occurrence);
  if (!original) return;
  if (proposal.locus?.code && fingerprint(locus(original)) !== fingerprint(proposal.locus)) return;
  const exact = answer.defects.find((d) => occurrence(d) === proposal.occurrence);
  if (exact || !proposal.locus?.code) return exact;
  return answer.defects.find((candidate) => {
    const pair = { original, candidate };
    const match = compareLocations(pair);
    return match === "import" ? linkedEvidence(challenge, pair) : match;
  });
}

type Pair = { original: Diagnostic; candidate: Diagnostic };
export function sameOccurrence(pair: Pair) {
  return occurrence(pair.original) === occurrence(pair.candidate) || !!compareLocations(pair);
}

function compareLocations(pair: Pair) {
  const { original, candidate } = pair;
  const { subject } = locus(original);
  if (!subject || subject !== locus(candidate).subject) return false;
  const a = original.location;
  const b = candidate.location;
  if (!a || !b)
    return a === b && sameLabel(pair) && original.anchor.trim() === candidate.anchor.trim();
  if (a.path !== b.path) return false;
  if (importUse(pair)) return "import";
  return nearby({ a, b }) && matchesLocus(pair, a, b);
}

function sameLabel({ original, candidate }: Pair) {
  return normalizeCode(original.code) === normalizeCode(candidate.code);
}

function matchesLocus(pair: Pair, a: Span, b: Span) {
  const { original, candidate } = pair;
  const left = original.anchor.trim();
  const right = candidate.anchor.trim();
  if (left === right) {
    if (!overlaps({ a, b }) && /^(?:[$\w]+\.)*[$\w]+$|[$\w]\s*\(/u.test(left)) return false;
    return sameLabel(pair) || sharedCause(pair);
  }
  if (!overlaps({ a, b })) return false;
  if (!singleLine({ a, b }) || !encloses({ a, b })) return sameLabel(pair);
  return left.length < right.length
    ? contained(original, candidate)
    : contained(candidate, original);
}

function contained(inner: Diagnostic, outer: Diagnostic) {
  const pair = { original: inner, candidate: outer };
  if (inner.anchor.trim().length < 7) return containedCallee(inner, outer) && mechanism(pair, 1);
  return sameLabel(pair) || (outer.anchor.includes(inner.anchor.trim()) && sharedCause(pair));
}

type Span = NonNullable<Diagnostic["location"]>;
function singleLine({ a, b }: { a: Span; b: Span }) {
  return a.path === b.path && a.line === b.line && a.endLine === a.line && b.endLine === b.line;
}

function encloses({ a, b }: { a: Span; b: Span }) {
  return (
    (a.column <= b.column && a.endColumn >= b.endColumn) ||
    (b.column <= a.column && b.endColumn >= a.endColumn)
  );
}

const keyword =
  /^(?:if|else|for|while|switch|catch|return|const|let|var|function|class|new|import|throw|await|yield|with|match)$/u;
const invocation = /^([$A-Z_a-z][$\w]*(?:\.[$A-Z_a-z][$\w]*)*)\s*(\([$.\w,\s]*\))\s*;?$/u;

function callSite(anchor: string) {
  const prefix = /^\s*(?:(?:if\s*\([^(){};/'"]+\)|return|await)\s+)?/u.exec(anchor);
  const offset = prefix?.[0].length ?? 0;
  const match = invocation.exec(anchor.slice(offset).trimEnd());
  const callee = match?.[1];
  const args = match?.[2];
  if (!callee || !args || callee.split(".").some((part) => keyword.test(part))) return;
  return { callee, offset, args: args.replace(/\s/gu, "") };
}

function singleSpan(d: Diagnostic) {
  const s = d.location;
  if (!s || s.line !== s.endLine || s.endColumn - s.column !== d.anchor.length) return;
  return /[\r\n]/u.test(d.anchor) ? undefined : s;
}

function containedCallee(inner: Diagnostic, outer: Diagnostic) {
  const a = singleSpan(inner);
  const b = singleSpan(outer);
  const site = callSite(outer.anchor);
  if (!a || !b || !site || inner.anchor.length < 2) return false;
  const token = site.callee.split(".").at(-1);
  if (inner.anchor !== token && inner.anchor !== site.callee) return false;
  return a.endColumn === b.column + site.offset + site.callee.length;
}

function importedName(anchor: string, path: string) {
  const text = anchor.trim();
  if (path.endsWith(".py"))
    return /^from\s+[\w.]+\s+import\s+(?:\w+\s+as\s+)?(\w+)$/u.exec(text)?.[1];
  if (path.endsWith(".rs")) return /^use\s+(?:\w+::)+(?:\w+\s+as\s+)?(\w+)\s*;$/u.exec(text)?.[1];
  if (!/\.[cm]?[jt]sx?$/u.test(path)) return;
  const declaration = /^import\s+(.+?)\s+from\s+("[^"]+"|'[^']+')\s*;?$/u.exec(text)?.[1];
  if (!declaration) return;
  if (/^[$\w]+$/u.test(declaration)) return declaration;
  return /^\{\s*(?:[$\w]+\s+as\s+)?([$\w]+)\s*,?\s*\}$/u.exec(declaration)?.[1];
}

function redefined(text: string, name: string) {
  const conflict =
    /\b(?:shadow\w*|rebind\w*|rebound|reassign\w*|local (?:function|binding|parameter|variable))\b/iu;
  if (conflict.test(text)) return true;
  const locals = text.matchAll(/\b(?:const|let|var|function|def|fn|parameter)\s+([$\w]+)/gu);
  return [...locals].some((local) => local[1] === name);
}

function describesUse(d: Diagnostic, site: NonNullable<ReturnType<typeof callSite>>) {
  if (redefined(d.observed, site.callee)) return false;
  const calls = d.observed.matchAll(/(?<![$\w.])([$\w.]+)\s*(\([^()]*\))/gu);
  const uses = [...calls].filter((m) => m[1] === site.callee);
  return uses.length > 0 && uses.every((m) => m[2]?.replace(/\s/gu, "") === site.args);
}

function importUse(pair: Pair) {
  const { original, candidate } = pair;
  const a = singleSpan(original);
  const b = singleSpan(candidate);
  if (!a || !b || a.line === b.line || original.subject !== candidate.subject) return false;
  const [declaration, use] = a.line < b.line ? [original, candidate] : [candidate, original];
  const name = importedName(declaration.anchor, a.path);
  if (!name) return false;
  const site = callSite(use.anchor);
  if (!site || site.callee !== name) return false;
  return [declaration, use].every((d) => describesUse(d, site)) && mechanism(pair, 2);
}

function mechanism(pair: Pair, minimum: number) {
  const common = terms(pair.original.observed).intersection(terms(pair.candidate.observed));
  const syntax = terms(pair.original.anchor + " " + pair.candidate.anchor);
  const generic = terms("calls calling invokes directly direct import imports");
  return common.difference(syntax.union(generic)).size >= minimum && sharedCause(pair);
}

function covers(ref: Evidence, span: Span) {
  const loc = ref.location;
  return (
    loc &&
    loc.path === span.path &&
    (loc.line < span.line || (loc.line === span.line && loc.column <= span.column)) &&
    (loc.endLine > span.endLine ||
      (loc.endLine === span.endLine && loc.endColumn >= span.endColumn))
  );
}

function citations(
  evidence: readonly Evidence[],
  decision: Decision,
  own: Diagnostic,
  otherSite: Span,
) {
  const excerpt = hashBytes(new TextEncoder().encode(own.anchor));
  const location = fingerprint(own.location);
  const refs = evidence.filter(
    (e) =>
      decision.refs.includes(e.id) &&
      e.claim === decision.part.claim &&
      e.kind === "file" &&
      e.conversation !== null,
  );
  return refs.filter(
    (e) =>
      e.excerpt === excerpt &&
      fingerprint(e.location) === location &&
      refs.some(
        (other) =>
          other.conversation === e.conversation &&
          other.source === e.source &&
          other.side === e.side &&
          covers(other, otherSite),
      ),
  );
}

function competingUse(decision: Decision, use: Diagnostic) {
  const name = callSite(use.anchor)?.callee;
  return decision.defects.some(
    (d) =>
      d !== use &&
      d.subject === use.subject &&
      d.location?.path === use.location?.path &&
      callSite(d.anchor)?.callee === name,
  );
}

function linkedEvidence({ prior, answer, evidence }: Challenge, { original, candidate }: Pair) {
  const a = original.location;
  const b = candidate.location;
  if (!a || !b || prior.part.subjects !== answer.part.subjects) return false;
  const use = a.line < b.line ? candidate : original;
  if (competingUse(prior, use) || competingUse(answer, use)) return false;
  const first = citations(evidence, prior, original, b);
  const second = citations(evidence, answer, candidate, a);
  return first.some((e) =>
    second.some(
      (other) =>
        e.conversation !== other.conversation && e.source === other.source && e.side === other.side,
    ),
  );
}

function nearby({ a, b }: { a: Span; b: Span }) {
  return a.path === b.path && a.line <= b.endLine + 2 && b.line <= a.endLine + 2;
}

function overlaps({ a, b }: { a: Span; b: Span }) {
  return (
    (a.line < b.endLine || (a.line === b.endLine && a.column < b.endColumn)) &&
    (b.line < a.endLine || (b.line === a.endLine && b.column < a.endColumn))
  );
}

function normalizeCode(code: string) {
  return code
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/gu, "-");
}

function terms(text: string) {
  const words = text.toLowerCase().match(/\p{L}{4,}/gu);
  return new Set(
    words?.filter(
      (word) => !/^(?:this|that|with|from|when|then|will|does|into|have|only|without)$/u.test(word),
    ),
  );
}

function sharedCause({ original, candidate }: Pair) {
  const a = terms(original.observed + " " + original.code);
  const b = terms(candidate.observed + " " + candidate.code);
  const shared = a.intersection(b);
  if (!shared.size || shared.size * 3 < Math.min(a.size, b.size)) return false;
  const effects = terms(original.consequence).intersection(terms(candidate.consequence));
  return shared.union(effects).size >= 2;
}
