import { Effect, Schema } from "effect";
import { CheckError, problem } from "../../check/index.ts";
export const modelError = () => problem("Review provider unavailable", "provider");
export const unavailable = () => problem("Could not read or commit the review journal", "journal");
export function durable<A>(action: (signal: AbortSignal) => Promise<A>) {
  return Effect.tryPromise({
    try: action,
    catch: (e) => (e instanceof CheckError ? e : unavailable()),
  });
}
const hidden = "[redacted]";
const privateKey =
  /-----BEGIN [^\n-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n-]*PRIVATE KEY-----|$)/gu;
const credential = /\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w.+/=-]{8,}/gu;
const authorization = /\bauthorization[ \t]*:[ \t]*(?:Bearer|Basic)\s+[^\r\n"',`]+/giu;
const bearer = /(?:^|(?<=["'`]))(?:Bearer|Basic)[ \t]+[\w.+/=-]+(?=$|[\r\n"'`;,\\])/gimu;
const embedded = /\b(?:Bearer|Basic)[ \t]+(?=[\w.+/=-]*[\d.+/=-])[\w.+/=-]{8,}/giu;
const header = /\b(?:set-)?cookie:[ \t]*[\w.-]+=[^\n\r"'`\\]*/giu;
const key = /^(?:authorization|(?:set-)?cookie|[\w-]*(?:token|password|secret|api[_-]?key))$/iu;
const literal =
  /(?<![\w./-])(["']?)([\w-]+)\1\s*[:=]\s*(["'`])((?:\\[\s\S]|(?!\3)[^\\])*)\3((?:\s*\+\s*["'`][^"'`]*["'`])*)/gu;
const assignment =
  /^([ \t]*(?:export[ \t]+)?([\w-]+)[ \t]*[:=][ \t]*)([\w.+/=-]+)[ \t]*[;,]?[ \t]*$/gmu;
const template = /^Bearer \$\{[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)*\}$/iu;
function sensitive(name: string, value: string) {
  if (!key.test(name) || !value || value === hidden) return false;
  if (/^authorization$/iu.test(name) && template.test(value)) return false;
  if (
    /^(?:registered|example|test|mock) (?:client|application)$/u.test(value) &&
    /client[_-]?secret$/iu.test(name)
  )
    return false;
  return true;
}
function mask(text: string) {
  return text
    .split("\n")
    .map(() => hidden)
    .join("\n");
}
function scrub(text: string) {
  return text
    .replace(privateKey, mask)
    .replace(
      literal,
      (match, ...[, name, quote, value, rest]: [string, string, string, string, string]) =>
        sensitive(name, value + rest)
          ? match.slice(0, -value.length - rest.length - 1) + mask(value + rest) + quote
          : match,
    )
    .replace(assignment, (match, prefix: string, name: string, value: string) => {
      if (!key.test(name)) return match;
      if (/^[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)+$/iu.test(value) && !value.startsWith("eyJ"))
        return match;
      if (
        /^[a-z_]+$/iu.test(value) &&
        !/password|api[_-]?key/iu.test(name) &&
        !prefix.includes("=")
      )
        return match;
      return prefix + hidden;
    })
    .replace(credential, hidden)
    .replace(authorization, (value) =>
      template.test(value.slice(value.indexOf(":") + 1).trim()) ? value : mask(value),
    )
    .replace(bearer, hidden)
    .replace(embedded, hidden)
    .replace(header, hidden);
}

const json = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const quoted = /"(?:[^"\\\n]|\\.)*"/gu;
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));
function escapedFields(text: string, depth: number) {
  if (!text.includes("\\")) return text;
  return text.replace(quoted, (match) => {
    if (!match.includes("\\")) return match;
    const field = decode(match);
    if (field._tag === "None") return match;
    const clean = inspect(field.value, depth + 1);
    return clean === field.value ? match : JSON.stringify(clean);
  });
}
function inspect(text: string, depth: number): string {
  if (depth > 6) return hidden;
  if (!/^\s*[[{"]/u.test(text) || json(text)._tag === "None")
    return scrub(escapedFields(text, depth));
  let keyName = "";
  return text.replace(quoted, (match, offset: number) => {
    const field = decode(match);
    if (field._tag === "None") return JSON.stringify(hidden);
    const colon = /\s*:/uy;
    colon.lastIndex = offset + match.length;
    if (colon.test(text)) {
      keyName = field.value;
      return match;
    }
    const value = field.value;
    const clean = sensitive(keyName, value) ? hidden : inspect(value, depth + 1);
    keyName = "";
    return value === clean ? match : JSON.stringify(clean);
  });
}
export function redact(text: string) {
  return inspect(text, 0);
}
