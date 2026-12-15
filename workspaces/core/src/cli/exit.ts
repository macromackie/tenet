import type { Sealed } from "../evidence/index.ts";
import type { Exit } from "./definitions.ts";

export function exitCode({ manifest, report }: Sealed): Exit {
  if (manifest.end === "cancelled") return 130;
  if (manifest.end === "failed") return 3;
  if (report.coverage.violated) return 1;
  return report.complete ? 0 : 2;
}

export const exits: readonly { code: Exit; description: string }[] = [
  { code: 130, description: "The caller cancelled verification." },
  { code: 3, description: "Invalid invocation, configuration or operational failure." },
  { code: 1, description: "A confirmed violation, even with gaps." },
  { code: 2, description: "Incomplete verification with no confirmed violation." },
  { code: 0, description: "Success with no violations or missing requested evidence." },
];
