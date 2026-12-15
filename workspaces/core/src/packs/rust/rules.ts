import { Effect } from "effect";
import { type Inspection, unsafe } from "../inspection.ts";

export const unsafeContainment = Effect.fn("tenet.packs.unsafeContainment")(function* (
  check: Inspection,
) {
  const { path } = check;
  if (!path.endsWith(".rs") || (unsafe.test(path) && check.declared(path))) return;
  const text = yield* check.text(path);
  if (text === null) {
    check.gaps.add("Missing Rust source " + path);
    return;
  }
  const code = text.replace(
    /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|r(#+)"[\s\S]*?"\1|"(?:\\.|[^"\\])*"/gu,
    (token) => token.replace(/[^\r\n]/g, " "),
  );
  for (const match of code.matchAll(/\bunsafe\s*(?:\{|(?:extern\s+)?fn\b)/gu)) {
    const line = code.slice(0, match.index).split("\n").length;
    const column = match.index - code.lastIndexOf("\n", match.index);
    check.fail(
      { path, line, column },
      "Undeclared Rust unsafe operation",
      "Unsafe operations bypass the audited boundary.",
    );
  }
});
