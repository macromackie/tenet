import type { Finding } from "../../evidence/index.ts";
import { orderedReport, guidance, type RenderInput } from "./preview.ts";
import { exitCode } from "../exit.ts";

function result(f: Finding, preview: boolean) {
  const uri = f.path.split("/").map(encodeURIComponent).join("/");
  const region = { startLine: f.line, startColumn: f.column };
  return {
    ruleId: f.clause,
    level: f.severity === "info" ? "note" : f.severity,
    message: { text: preview ? f.message : `${f.message} · tenet ask ${f.ask}` },
    locations: [{ physicalLocation: { artifactLocation: { uri }, region } }],
    partialFingerprints: { "tenet/v1": f.fingerprint },
    properties: {
      id: f.id,
      observed: f.observed,
      expected: f.expected,
      consequence: f.consequence,
      guidance: f.guidance,
      evidence: f.evidence,
      ask: preview ? undefined : f.ask,
    },
  };
}

function advice({ roadmap }: RenderInput) {
  const messages = [];
  for (const step of roadmap?.steps ?? []) {
    if (step.advisory)
      messages.push({ level: "note", message: { text: guidance(step) }, properties: { step } });
  }
  return messages;
}

function notifications(input: RenderInput) {
  const { manifest, report } = input;
  const { run, obligations } = report;
  const messages = [];
  messages.push(...advice(input));
  if (manifest.end !== "finished") {
    const level = manifest.end === "failed" ? "error" : "warning";
    messages.push({ level, message: { text: `${run} verification ${manifest.end}.` } });
  }
  for (const row of obligations) {
    if (row.outcome === "excluded" || !row.reason) continue;
    const gap = row.outcome === "violated" ? "remaining gap" : "unverified";
    const text = `${run} ${gap} for ${row.subject} [${row.clause}] — ${row.reason}`;
    messages.push({ level: "warning", message: { text } });
  }
  return messages;
}

function accounting({ report }: RenderInput) {
  if (report.schema === "tenet.check/1") return {};
  const { comparison, advisories, causes, exclusions, timing } = report;
  const { completeness_reason, native, overlay, overlay_file, base, clauses } = report;
  return {
    comparison,
    advisories,
    causes,
    exclusions,
    timing,
    completeness_reason,
    native,
    overlay,
    overlay_file,
    base,
    clauses,
  };
}
export function sarif(sealed: RenderInput): string {
  const { manifest } = sealed;
  const report = orderedReport(sealed);
  const { run, snapshot, mode, scope, complete, coverage, findings } = report;
  const rules = new Map(
    findings.map((f) => [f.clause, { id: f.clause, help: { text: f.guidance } }]),
  );
  const log = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: "Tenet", rules: [...rules.values()] } },
        invocations: [
          {
            executionSuccessful: complete,
            exitCode: exitCode(sealed),
            toolExecutionNotifications: notifications(sealed),
          },
        ],
        results: findings.map((f) => result(f, mode === "reshape")),
        properties: {
          run,
          snapshot,
          mode,
          scope,
          complete,
          coverage,
          end: manifest.end,
          ...accounting(sealed),
        },
      },
    ],
  };
  return JSON.stringify(log) + "\n";
}
