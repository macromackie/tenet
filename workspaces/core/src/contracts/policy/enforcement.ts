import { markdown, splitDocument } from "./markdown.ts";
import type { Contract } from "./policy-schema.ts";

type Claim = { kind: "command" | "ast-grep"; target: string; line: number };

const inactive =
  /\b(?:examples?|histor(?:y|ic|ical|ically)|previously|formerly|retired|removed|deprecated|disabled|obsolete|legacy|review[- ]only|manual(?:ly)?|no longer|proposed|planned|superseded|used to)\b/iu;
const negative =
  /\b(?:not|never|isn['’]t|aren['’]t|was|were|would|could|will|once|formerly|e\.g\.)\s/iu;
const command = /\b(?:enforced|checked|verified|validated) by\s*:?\s*\x60([^\x60]+)\x60/giu;
const rule =
  /\bast-grep\s+\x60([^\x60]+)\x60\s*(?:\([^)]*\)\s*)?(?::\s*)?(?:rejects|checks|enforces|flags|detects|enforced|enabled|blocks)\b/giu;

function* assertions(text: string, line: number): Generator<Claim> {
  for (const sentence of text.split(/(?<=[.!?;])\s+(?=[A-Z*-])/u)) {
    const prose = sentence.replace(/\x60[^\x60]*\x60/gu, "");
    if (inactive.test(prose) || /\breview decides\b/iu.test(prose)) continue;
    for (const [kind, pattern] of [
      ["command", command],
      ["ast-grep", rule],
    ] as const) {
      for (const match of sentence.matchAll(pattern)) {
        const target = match[1]?.trim();
        const before = sentence.slice(0, match.index);
        if (target && !negative.test(before)) yield { kind, target, line };
      }
    }
  }
}

function section(line: string, ignored: number) {
  const heading = /^ {0,3}(#{1,6})\s+(.*)$/u.exec(line);
  if (!heading) return null;
  const level = heading[1]?.length ?? 0;
  if (ignored && level > ignored) return ignored;
  return /^(?:examples?|history|historical notes?|retired|review[- ]only|legacy)\b/iu.test(
    heading[2] ?? "",
  )
    ? level
    : 0;
}

export function enforcementClaims(contract: Contract) {
  const parts = splitDocument(contract.source);
  const claims: Claim[] = [];
  if (!parts) return claims;
  let line = parts.header.split("\n").length + 2;
  let ignored = 0;
  const body = parts.body.replace(/<!--[\s\S]*?-->/gu, (comment) =>
    comment.replace(/[^\n]/gu, " "),
  );
  for (const item of markdown(body)) {
    line++;
    if (item.code || /^(?: {4}|\s*>)/u.test(item.line)) continue;
    const next = section(item.line, ignored);
    if (next !== null) ignored = next;
    else if (!ignored) claims.push(...assertions(item.line, line));
  }
  return claims;
}
