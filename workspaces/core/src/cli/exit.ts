import type { Exit } from "./definitions.ts";
export const exits: readonly { code: Exit; description: string }[] = [
  { code: 130, description: "The caller cancelled verification." },
  {
    code: 3,
    description:
      "Missing OPENROUTER_API_KEY for check or ask, invalid input or operational failure.",
  },
  { code: 1, description: "A confirmed violation, even with gaps, or a blocked sync." },
  { code: 2, description: "Incomplete verification or unavailable requested evidence." },
  { code: 0, description: "Success with no violations or missing requested evidence." },
];
