import { Effect } from "effect";
import { invalid } from "./errors.ts";
import type * as C from "../contracts/index.ts";
import type { Investigation, Side } from "./boundary.ts";
import { source } from "./read.ts";

export type Wording = {
  side: Side;
  path: string;
  id: string;
  digest: string;
  body: string;
  startLine: number;
  endLine: number;
  startByte: number;
  endByte: number;
};

// Match the contract parser's section boundaries. A fenced example can repeat a real anchor.
function* headings(text: string) {
  const front = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/u.exec(text);
  if (!front) return;
  let fence = "";
  let offset = front[0].length;
  for (const line of text.slice(offset).split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && line.trim() === marker) fence = "";
    }
    if (!fence && /^ {0,3}##\s/u.test(line)) yield { offset, line };
    offset += line.length + 1;
  }
}

const range = Effect.fnUntraced(function* (text: string, contract: C.Contract, id: string) {
  const index = contract.clauses.findIndex((c) => c.id === id);
  const sections = [...headings(text)];
  const heading = sections[index];
  if (!heading || !heading.line.trimEnd().endsWith("{" + id.slice(id.indexOf("#")) + "}"))
    return yield* invalid("Missing frozen clause " + id);
  const start = Math.min(text.length, heading.offset + heading.line.length + 1);
  const body = text.slice(start, sections[index + 1]?.offset).trimEnd();
  const prefix = text.slice(0, start);
  const startByte = Buffer.byteLength(prefix);
  const startLine = prefix.split("\n").length;
  return {
    body,
    startLine,
    endLine: startLine + body.split("\n").length - 1,
    startByte,
    endByte: startByte + Buffer.byteLength(body),
  };
});

export const freeze = Effect.fnUntraced(function* (
  investigation: Investigation,
  side: Side,
  id: string,
) {
  const { contracts } = investigation.project[side].policy;
  const contract = contracts.find((c) => c.clauses.some((clause) => clause.id === id));
  if (!contract) return yield* invalid("Missing frozen clause " + id);
  const { path } = contract;
  const file = yield* source(side, path, investigation);
  if (!file) return yield* invalid("Missing frozen contract " + path);
  return { side, path, id, digest: file.digest, ...(yield* range(file.text, contract, id)) };
});
