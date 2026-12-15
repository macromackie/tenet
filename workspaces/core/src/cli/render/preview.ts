import type { Sealed } from "../../evidence/index.ts";
import type { Roadmap, RoadmapStep } from "../../guide/index.ts";

export type RenderInput = Sealed & { roadmap?: Roadmap };

export function orderedReport({ report, roadmap }: RenderInput) {
  if (!roadmap) return report;
  const findings = roadmap.steps.flatMap((step) =>
    step.findings.map((finding) => ({
      ...finding,
      guidance: guidance(step) + " " + finding.guidance,
    })),
  );
  return { ...report, findings };
}

export function guidance(step: RoadmapStep) {
  const detail = step.advisory ? " " + step.detail : "";
  return step.order + ". " + step.summary + detail;
}
