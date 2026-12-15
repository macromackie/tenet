import type { Exit } from "./definitions.ts";
export { verdict as exitCode } from "../evidence/index.ts";
export const exits: readonly { code: Exit; description: string }[] = [
  { code: 130, description: "The caller cancelled verification." },
  { code: 3, description: "Invalid invocation, configuration or operational failure." },
  { code: 1, description: "A confirmed violation, even with gaps." },
  { code: 2, description: "Incomplete verification with no confirmed violation." },
  { code: 0, description: "Success with no violations or missing requested evidence." },
];
