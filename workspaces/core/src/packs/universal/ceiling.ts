import { explicitRoles, type CeilingEvidence } from "../../contracts/index.ts";
import { roleAssignment, type FunctionComplexity, type SymbolRef } from "../../graph/index.ts";
import type { Inspection } from "../inspection.ts";

const risk = "Oversized units make changes harder to isolate.";

function measure(check: Inspection, path: string, lines: number, nominal: 300 | 50, test = false) {
  const [explicit] = explicitRoles(check.ctx.policy.config?.roles)(path);
  if (test && explicit !== "production") return false;
  const { role, reason: role_reason } = roleAssignment(path, "", [], explicit);
  const ceiling: CeilingEvidence = check.item.ratchet?.evidence ?? {
    nominal,
    actual: lines,
    allowed: nominal,
    role,
    role_reason,
    authority: check.rule.clause,
    seed: null,
    base: null,
  };
  if (check.path === path) Object.assign(check.support, { role, role_reason, lines, ceiling });
  return lines > ceiling.allowed;
}

export function fileSize(check: Inspection, path: string, lines: number) {
  if (!measure(check, path, lines, 300)) return;
  check.fail(
    { path, line: 301, column: 1 },
    lines + " lines exceed the 300-line file ceiling",
    risk,
    path,
  );
}

export function functionSize(check: Inspection, symbol: SymbolRef, score?: FunctionComplexity) {
  if (symbol.erased || !["function", "method", "def", "fn"].includes(symbol.shape)) return;
  if (!measure(check, symbol.path, symbol.lines, 50, symbol.role === "test")) return;
  let guidance = check.rule.text;
  if (score?.markupLines) {
    if (check.path === symbol.path) check.support.markupLines = score.markupLines;
    guidance =
      score.markupLines +
      " lines contain JSX markup. Extract a cohesive view into a named component.";
  }
  check.fail(
    symbol,
    symbol.name + " exceeds the 50-line function ceiling at " + symbol.lines + " lines",
    risk,
    symbol.id,
    guidance,
  );
}
