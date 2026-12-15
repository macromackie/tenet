import { orderedReport, type RenderInput } from "./preview.ts";
import type { Progress } from "../../evidence/index.ts";
import type { Event } from "../definitions.ts";

function line(event: Event): string {
  return JSON.stringify(event) + "\n";
}

export function progress(run: string, data: Progress): string {
  return line({ schema: "tenet.event/1", run, type: "progress", data });
}

export function jsonl(run: RenderInput): string {
  const report = orderedReport(run);
  return line({ schema: "tenet.event/1", run: report.run, type: "result", report });
}
