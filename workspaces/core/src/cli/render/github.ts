import { appendFileSync, openSync, closeSync, constants, fstatSync } from "node:fs";
import { isAbsolute } from "node:path";
import { Effect } from "effect";
import { type CheckReport, type ChecklistDoc } from "../../check/index.ts";
import { report } from "./report.ts";
import { clean } from "../renderer.ts";
import { write, ioError, usage } from "../io.ts";
import type { IO } from "../definitions.ts";
function escape(value: string) {
  return Bun.stripANSI(value)
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
}
function property(value: string) {
  return escape(value).replaceAll(":", "%3A").replaceAll(",", "%2C");
}
export function github(r: CheckReport, doc?: ChecklistDoc) {
  const annotations = [];
  for (const f of r.findings) {
    const l = f.location;
    if (!l || r.stale || !f.cell.endsWith("/head") || !f.blocking) continue;
    const evidence = doc?.evidence.filter(
      (e) => f.evidence.includes(e.id) && e.location?.path === l.path,
    );
    if (evidence?.length && evidence.every((e) => e.side === "base")) continue;
    const title = property(r.run + "/" + f.id + " " + f.clauses.join(", "));
    const message = escape(
      [f.observed, f.expected, f.guidance, "Evidence " + f.evidence.join(", ")].join("\n"),
    );
    annotations.push(
      "::error file=" +
        property(l.path) +
        ",line=" +
        l.line +
        ",col=" +
        l.column +
        ",title=" +
        title +
        "::" +
        message,
    );
  }
  const safe = report({ result: r, doc })
    .split("\n")
    .map((s) => clean(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"))
    .join("\n");
  return {
    annotations: annotations.map((s) => s + "\n").join(""),
    summary: "### Tenet " + r.run + "\n\n<pre>" + safe + "</pre>\n",
  };
}
export const actions = Effect.fn("tenet.cli.actions")(function* (
  r: CheckReport,
  io: IO,
  doc?: ChecklistDoc,
) {
  const { annotations, summary } = github(r, doc);
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return yield* write(io.out, annotations + summary);
  if (!isAbsolute(path)) return yield* usage("Expected an absolute step summary path.");
  yield* Effect.try({
    try: () => {
      const flags =
        constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_NOFOLLOW |
        constants.O_CREAT |
        constants.O_NONBLOCK;
      const fd = openSync(path, flags, 0o600);
      using fileHandle = {
        [Symbol.dispose]() {
          closeSync(fd);
        },
      };
      void fileHandle;
      const file = fstatSync(fd);
      if (!file.isFile() || file.nlink !== 1) return false;
      appendFileSync(fd, summary);
      return true;
    },
    catch: ioError,
  }).pipe(
    Effect.flatMap((ok) => (ok ? Effect.void : Effect.fail(usage("Unsafe step summary target.")))),
  );
  yield* write(io.out, annotations);
});
