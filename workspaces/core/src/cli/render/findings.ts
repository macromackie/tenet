import type { Finding, ChecklistDoc } from "../../check/index.ts";
import { clean } from "../renderer.ts";
export function finding(run: string, f: Finding, doc?: ChecklistDoc) {
  const l = f.location;
  const handle = run + "/" + f.id;
  const lines = [(f.blocking ? "FAIL  " : "NOTE  ") + f.clauses.join(", ") + "   " + handle];
  if (l)
    lines.push(
      "      " + l.path + ":" + l.line + ":" + l.column + "–" + l.endLine + ":" + l.endColumn,
    );
  lines.push(
    "      " + f.observed,
    "      " + f.consequence,
    "      Expected  " + f.expected,
    "      " + f.guidance,
    "      Evidence  " + evidence(f, doc),
    "      Ask       tenet ask " + handle + ' "What evidence would settle this?"',
  );
  return lines.map(clean).join("\n");
}

function evidence(f: Finding, doc?: ChecklistDoc) {
  const spans = f.evidence.map((id) => {
    const location = doc?.evidence.find((e) => e.id === id)?.location;
    return location ? location.path + ":" + location.line + "–" + location.endLine : id;
  });
  const workers = f.confirmedBy.map((id) => doc?.decisions.find((d) => d.id === id)?.worker ?? id);
  return [...new Set(spans)].join(" · ") + " · confirmed by " + workers.join(", ");
}
