import type { Digest } from "../../snapshot/index.ts";

const environment = /(^|\/)\.env(?:\.(?:local|production|development|test))*$/iu;
const key = /^\s*-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/imu;
const embeddedKey =
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:[\s"',+]|\\[rn])*(?:[A-Za-z0-9+/]{16}|Proc-Type:)/iu;
// Older snapshots contain this complete, inert redaction example as a source literal.
// Exclude only that literal. Scan the rest of the same file for other credentials.
const dummy = JSON.stringify(
  ["-----BEGIN PRIVATE KEY-----", "abcdefghijk" + "12345", "-----END PRIVATE KEY-----"].join("\n"),
);
const header = /^\s*authorization\s*:\s*(?:Bearer|Basic)(?:\s|$)/iu;
const placeholder =
  /^[ \t]*Authorization:[ \t]+Bearer[ \t]+(?:YOUR_API_KEY|example-token|sk-\.\.\.placeholder|<live Nexus browser-session token>)[ \t]*$/u;
const markdown = /\.(?:md|markdown)$/iu;

function fenceAt(line: string, open: string) {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
  const marker = match?.[1];
  if (!marker) return;
  const info = match[2]?.trim();
  if (!open) return { marker, http: info?.toLowerCase() === "http" };
  if (!info && marker.startsWith(open)) return { marker: "", http: false };
  return;
}

function permitted(path: string, http: boolean, line: string) {
  return http && markdown.test(path) && placeholder.test(line);
}
export function privateInput(path: string, data: Uint8Array) {
  if (environment.test(path)) return true;
  const text = new TextDecoder().decode(data);
  if (key.test(text) || (embeddedKey.test(text) && embeddedKey.test(text.replaceAll(dummy, ""))))
    return true;
  if (!/^\s*authorization\s*:/imu.test(text)) return false;
  if (/^\s*authorization\s*:\s*[\r\n\u2028\u2029]\s*(?:Bearer|Basic)\s+\S/imu.test(text))
    return true;
  return sensitiveHeaders(path, text);
}

function sensitiveHeaders(path: string, text: string) {
  let fence = { marker: "", http: false };
  let pending = false;
  for (const line of text.split(/\r\n|[\r\n\u2028\u2029]/u)) {
    const change = fenceAt(line, fence.marker);
    if (change) {
      fence = change;
      pending = false;
    } else if (header.test(line)) {
      if (!permitted(path, fence.http, line)) return true;
      pending = true;
    } else if (pending && /^\s+\S/u.test(line) && !/^\s+[\w-]+:/u.test(line)) return true;
  }
  return pending;
}

// A digest safe inside a Markdown example can still be sensitive at a different path.
export function disclosure() {
  const checked = new Set<string>();
  const retained = new Set<Digest>();
  return (path: string, hash: Digest) => {
    if (environment.test(path)) return "refuse";
    const context = String(markdown.test(path)) + hash;
    if (checked.has(context)) return "skip";
    checked.add(context);
    if (retained.has(hash)) return "inspect";
    retained.add(hash);
    return "retain";
  };
}
