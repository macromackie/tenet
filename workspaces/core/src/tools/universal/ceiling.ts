import type { SymbolRef, LocalMetrics } from "../../graph/index.ts";
import { ceiling } from "../ratchets.ts";
import type { Inspection } from "../inspection.ts";
const risk = "Oversized units make changes harder to isolate.";
export function fileSize(check: Inspection, path: string, lines: number) {
  const allowed = ceiling(check, lines, 300);
  if (allowed !== null && lines > allowed)
    check.fail(
      { path, line: allowed + 1, column: 1 },
      lines + " lines exceed the " + allowed + "-line file ceiling",
      risk,
      path,
    );
}
export function functionSize(
  check: Inspection,
  symbol: SymbolRef,
  score?: LocalMetrics["complexity"][number],
) {
  const allowed = ceiling(check, symbol.lines, 50);
  if (allowed === null || symbol.lines <= allowed) return;
  const guidance = score?.markupLines
    ? score.markupLines + " lines contain JSX markup. Extract a cohesive view."
    : check.rule.text;
  check.fail(
    symbol,
    symbol.name +
      " exceeds the " +
      allowed +
      "-line function ceiling at " +
      symbol.lines +
      " lines",
    risk,
    symbol.id,
    guidance,
  );
}
