import "./markdown.d.ts";
import { fingerprint } from "../snapshot/index.ts";
import { engineDigest } from "./boundary.ts" with { type: "macro" };
import { limits as sandbox } from "./sandbox.ts";
import { CODEMODE_MODULE_VERSION } from "@earendil-works/pi-durable/codemode";
import type { ReviewOptions } from "./provider.ts";
import { settings } from "./harness.ts";
import { declarations } from "./declarations.ts";
import coordinator from "./skills/coordinate.md" with { type: "text" };
import reviewer from "./skills/review.md" with { type: "text" };
import challenger from "./skills/challenge.md" with { type: "text" };
import ask from "./skills/ask.md" with { type: "text" };
import rubric from "./skills/rubric.md" with { type: "text" };
export const skills = { coordinator, reviewer, challenger, ask, rubric };
export const roles = ["coordinator", "reviewer", "challenger"] as const;
const skillDigest = fingerprint(skills);
const toolDigest = fingerprint(["protocol/2", JSON.stringify(roles.map(declarations))]);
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
  const { coordinator, standard, fast, challenger, trust, limits } = options;
  return {
    engine,
    skills: skillDigest,
    tools: toolDigest,
    trust,
    coordinator,
    fast,
    standard,
    challenger,
    settings: fingerprint([settings, limits, custom, endpoint]),
  };
}
