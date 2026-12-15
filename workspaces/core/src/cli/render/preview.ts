import type { CheckReport, Sealed } from "../../evidence/index.ts";
import { localStep, type Roadmap, type RoadmapStep } from "../../guide/index.ts";

type PreviewStep = Omit<RoadmapStep, "findings"> & { findingIds: readonly string[] };
export type PreviewReport = CheckReport & {
  roadmap: { steps: readonly PreviewStep[]; gaps: readonly string[] };
};

export type RenderInput = Sealed & { roadmap?: Roadmap };

export function orderedReport({ report, roadmap }: RenderInput) {
  if (!roadmap) return report;
  const findings = roadmap.steps.flatMap((step) =>
    step.findings.map((finding) => ({
      ...finding,
      guidance: guidance(step) + " " + finding.guidance,
    })),
  );
  const steps = roadmap.steps.map(({ findings, ...step }) => ({
    ...step,
    findingIds: findings.map((finding) => finding.id),
  }));
  return { ...report, findings, roadmap: { steps, gaps: roadmap.gaps } } satisfies PreviewReport;
}

export function guidance(step: RoadmapStep) {
  const detail = step.advisory ? " " + step.detail : "";
  return step.order + ". " + step.summary + detail;
}

function counts(steps: readonly RoadmapStep[], field: "kind" | "owner") {
  const groups = new Map<string, number>();
  for (const step of steps) {
    const name = step[field] ?? "repository";
    groups.set(name, (groups.get(name) ?? 0) + 1);
  }
  return [...groups].map(([key, count]) => ({ key, count }));
}

function breakdown(groups: ReturnType<typeof counts>) {
  return groups.map(({ key, count }) => key + " (" + count + ")").join(", ");
}

function remaining(steps: readonly RoadmapStep[]) {
  const owners = new Set(steps.map((step) => step.owner));
  const repository = owners.delete(null);
  let scope = "";
  if (owners.size) {
    scope = " across " + owners.size + (owners.size === 1 ? " package" : " packages");
    if (repository) scope += " and the repository root";
  }
  return "… and " + steps.length + " more" + scope + " (use --json for full roadmap)";
}

export function roadmapLines(steps: readonly RoadmapStep[]) {
  if (steps.length <= 20) return steps.map(guidance);
  const local = steps.filter(localStep).length;
  const owners = counts(steps, "owner").sort((a, b) => b.count - a.count);
  const more = owners.length > 5 ? " and " + (owners.length - 5) + " more" : "";
  const summary = [
    "By category: " + breakdown(counts(steps, "kind")),
    "By owner: " + breakdown(owners.slice(0, 5)) + more,
  ];
  if (local) summary.push("Steps under .local/ appear last (" + local + ").");
  return [
    ...summary,
    "",
    ...steps.slice(0, 15).map((step) => step.order + ". " + step.summary),
    remaining(steps.slice(15)),
  ];
}
