import { orderedReport, type RenderInput } from "./preview.ts";

export function json(run: RenderInput): string {
  return (run.roadmap ? JSON.stringify(orderedReport(run)) : run.bytes) + "\n";
}
