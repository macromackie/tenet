import type { Finding } from "../../evidence/index.ts";
import { orderedReport, guidance, type RenderInput } from "./preview.ts";

function escapeData(value: string) {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function property(value: string) {
  return escapeData(value).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

function annotation(f: Finding, preview: boolean) {
  const level = f.severity === "info" ? "notice" : f.severity;
  const title = property(`${f.clause} [${f.fingerprint}]`);
  const message = escapeData(
    preview ? f.message + " · " + f.guidance : `${f.message} · tenet ask ${f.ask}`,
  );
  return `::${level} file=${property(f.path)},line=${f.line},col=${f.column},title=${title}::${message}\n`;
}

function advice({ roadmap, report }: RenderInput) {
  const notices = [];
  for (const step of roadmap?.steps ?? []) {
    if (!step.advisory) continue;
    const title = "Tenet preview advice";
    const location = step.subject === "." ? "" : "file=" + property(step.subject) + ",";
    notices.push(
      "::notice " + location + "title=" + title + "::" + escapeData(guidance(step)) + "\n",
    );
  }
  if (report.schema === "tenet.check/2") {
    for (const a of report.advisories.slice(0, 12)) {
      const detail = escapeData(a.subject + " — " + a.message);
      notices.push("::notice title=tenet " + property(a.kind) + "::" + detail + "\n");
    }
  }
  return notices.join("");
}
export function github(input: RenderInput): string {
  const { manifest } = input;
  const report = orderedReport(input);
  const annotations =
    report.findings.map((f) => annotation(f, report.mode === "reshape")).join("") + advice(input);
  if (report.complete) return annotations;
  const status = manifest.end === "finished" ? "incomplete" : manifest.end;
  const gap = report.obligations.find((row) => row.outcome !== "excluded" && row.reason);
  let message = `${report.run} ${status}. ${report.coverage.unverified} unverified obligations.`;
  if (report.schema === "tenet.check/2" && report.completeness_reason)
    message += ` ${report.completeness_reason}.`;
  if (gap) message += ` Remaining gap for ${gap.subject} [${gap.clause}] — ${gap.reason}`;
  return annotations + `::warning title=tenet incomplete verification::${escapeData(message)}\n`;
}
