import type { ChecklistDoc } from "../../check/index.ts";
import type { Format, IO } from "../definitions.ts";
import { write } from "../io.ts";
import { report } from "./report.ts";
export { github } from "./github.ts";
import { actions } from "./github.ts";
import { json, type Report } from "./json.ts";
import { text } from "./text.ts";
export function render(
  r: Report,
  format: Format,
  io: IO,
  doc?: ChecklistDoc,
  generated?: ReadonlySet<string>,
) {
  if (format === "json") return write(io.out, json(r));
  if (r.schema === "tenet.check/3")
    return format === "github" ? actions(r, io, doc) : write(io.out, report({ result: r, doc }));
  return write(io.out, text(r, generated));
}
