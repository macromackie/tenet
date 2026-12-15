import type { Sealed } from "../../evidence/index.ts";
import type { Format } from "../definitions.ts";
import { github } from "./github.ts";
import { json } from "./json.ts";
import { jsonl } from "./jsonl.ts";
import { sarif } from "./sarif.ts";
import { text } from "./text.ts";

export function render(run: Sealed, format: Format): string {
  return { text, json, jsonl, sarif, github }[format](run);
}
