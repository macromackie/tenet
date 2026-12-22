import { ok } from "node:assert";
import { piGraph } from "./check-graph.ts";
import { runVerification } from "./check.ts";

if (import.meta.main) {
  ok(process.argv.length === 2, "Use mise run test (no extra arguments)");
  runVerification({ profile: "core/test", graph: piGraph });
}
