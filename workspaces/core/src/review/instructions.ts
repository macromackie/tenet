import "./markdown.d.ts";
import { fingerprint } from "../snapshot/index.ts";
import { engineDigest } from "./boundary.ts" with { type: "macro" };
import { limits as sandbox } from "./sandbox.ts";
import { CODEMODE_MODULE_VERSION } from "@earendil-works/pi-durable/codemode";
import type { ReviewOptions } from "./provider.ts";
import { settings } from "./harness.ts";
import { declarations } from "./declarations.ts";
import coordinator from "./skills/coordinate.md" with { type: "text" };
import worker from "./skills/review.md" with { type: "text" };
import ask from "./skills/ask.md" with { type: "text" };
import rubric from "./skills/rubric.md" with { type: "text" };
export const skills = { coordinator, worker, ask, rubric };
export const roles = ["coordinator", "worker"] as const;
const skillDigest = fingerprint(skills);
const toolDigest = fingerprint(["protocol/3", JSON.stringify(roles.map(declarations))]);
const engine = fingerprint([
  "review/3",
  "pi-durable/1.10.0",
  CODEMODE_MODULE_VERSION,
  sandbox,
  engineDigest(),
]);

export function verifier({
  options,
  custom,
  endpoint,
}: {
  options: ReviewOptions;
  custom: boolean;
  endpoint: string | null;
}) {
  const { coordinator, worker, pinWorkerEffort = false, trust, limits } = options;
  return {
    engine,
    skills: skillDigest,
    tools: toolDigest,
    trust,
    coordinator,
    worker,
    settings: fingerprint([settings, limits, custom, endpoint, pinWorkerEffort]),
  };
}
