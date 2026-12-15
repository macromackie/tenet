import { Effect } from "effect";
import { invalid, reviewError } from "./errors.ts";
import type * as C from "../contracts/index.ts";
import type { Investigation } from "./boundary.ts";
import { source } from "./read.ts";

type Request = { path: string } | { all: true };
type Change = C.Project["changes"][number];

function lines(text: string) {
  return text.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/gu) ?? [];
}

function range(start: number, count: number) {
  return (count ? start + 1 : start) + "," + count;
}

function hunk(before: string[], after: string[]) {
  let prefix = 0;
  const size = Math.min(before.length, after.length);
  while (prefix < size && before[prefix] === after[prefix]) prefix++;
  if (prefix === before.length && prefix === after.length) return [];
  let suffix = 0;
  while (prefix + suffix < size && before.at(-suffix - 1) === after.at(-suffix - 1)) suffix++;
  const start = Math.max(0, prefix - 3);
  const skip = Math.max(0, suffix - 3);
  const old = range(start, before.length - skip - start);
  const current = range(start, after.length - skip - start);
  return [
    `@@ -${old} +${current} @@\n`,
    ...before.slice(start, prefix).map((value) => " " + value),
    ...before.slice(prefix, before.length - suffix).map((value) => "-" + value),
    ...after.slice(prefix, after.length - suffix).map((value) => "+" + value),
    ...after.slice(after.length - suffix, after.length - skip).map((value) => " " + value),
  ];
}

const patch = Effect.fnUntraced(function* (change: Change, investigation: Investigation) {
  const from = change.kind === "rename" ? change.from : change.path;
  const base = yield* source("base", from, investigation);
  const head = yield* source("head", change.path, investigation);
  const old = base ? "a/" + from : "/dev/null";
  const current = head ? "b/" + change.path : "/dev/null";
  return [
    `--- ${old}\n+++ ${current}\n`,
    ...hunk(lines(base?.text ?? ""), lines(head?.text ?? "")),
  ];
});

const select = Effect.fnUntraced(function* (request: Request, investigation: Investigation) {
  let path: string;
  if ("path" in request && request.path === ".") path = ".";
  else if ("path" in request) path = yield* investigation.view.snapshot.file.input(request.path);
  else if (request.all === true) path = ".";
  else return yield* invalid("Expected a path or explicit all");
  const changes = yield* investigation.changes(path);
  if (!changes.length && path !== ".") {
    for (const side of ["base", "head"] as const) {
      const { get, snapshot } = investigation.reader(side);
      yield* get(snapshot.file, path);
    }
  }
  return changes;
}, Effect.mapError(reviewError));

export const diff = Effect.fnUntraced(function* (request: Request, investigation: Investigation) {
  const changes = yield* select(request, investigation);
  let value = "";
  let count = 0;
  for (const change of changes) {
    for (const line of yield* patch(change, investigation)) {
      const output = /[\r\n]$/u.test(line) ? line : line + "\n\\ No newline at end of file\n";
      if (value.length + output.length > 65536 || ++count > 400) {
        const gap = "Diff truncated";
        investigation.gaps.add(gap);
        return { value, gaps: [gap] };
      }
      value += output;
    }
  }
  return { value, gaps: [] };
});
