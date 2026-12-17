import { cargo, clippy } from "./cargo.ts";
import type { Adapter } from "../diagnostics.ts";
import { rustCode } from "../../graph/index.ts";
import { Effect } from "effect";
import { type Rules, type Inspection, unsafe } from "../inspection.ts";

const unsafeContainment = Effect.fn("tenet.tools.unsafeContainment")(function* (check: Inspection) {
  const { path } = check;
  if (!path.endsWith(".rs") || (unsafe.test(path) && check.declared(path))) return;
  const text = yield* check.text(path);
  if (text === null) {
    check.gaps.add("Missing Rust source " + path);
    return;
  }
  const code = rustCode(text);
  const rows = code.split("\n");
  for (const match of code.matchAll(/\bunsafe\s*(?:\{|(?:extern\s+)?fn\b)/gu)) {
    const line = code.slice(0, match.index).split("\n").length;
    const column = match.index - code.lastIndexOf("\n", match.index);
    check.fail(
      { path, line, column },
      "Undeclared Rust unsafe operation",
      "Unsafe operations bypass the audited boundary.",
      rows[line - 1]?.trim() || match[0],
    );
  }
});

export const rust1 = {
  "unsafe-containment": [
    "file",
    "Restrict unsafe blocks and functions to declared hazards.",
    { inspect: unsafeContainment, local: true },
  ],
} satisfies Rules;
const rustfmt: Adapter = {
  argv: (paths) => ["rustfmt", "--check", "--files-with-diff", ...paths],
  parse({ out, report }) {
    report.different(out.stdout, /\.rs$/u);
  },
};

export const adapters = { clippy, rustfmt, cargo };
