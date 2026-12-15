import { Effect, Schema } from "effect";
import type { ObligationAssessment } from "../evidence/index.ts";
import { Advisory } from "../guide/index.ts";
import { CliIoError, ioError } from "./io.ts";

function validReferences(step: Advisory) {
  const { paths, operations, evidence, mechanism } = step;
  if (!paths?.length || !operations?.length || !evidence || !mechanism) return false;
  if (!matched(paths, operations, evidence)) return false;
  return step.kind === "hazard" || graduation(step, paths.length, operations, mechanism);
}
function matched(
  paths: readonly string[],
  operations: NonNullable<Advisory["operations"]>,
  evidence: readonly string[],
) {
  const locations = new Set(operations.map((op) => op.path));
  if (paths.length !== locations.size || paths.some((path) => !locations.has(path))) return false;
  return (
    operations.length === evidence.length && operations.every((op, i) => op.id === evidence[i])
  );
}

function graduation(
  step: Advisory,
  paths: number,
  operations: NonNullable<Advisory["operations"]>,
  mechanism: string,
) {
  if (step.kind !== "graduation" || !step.exclusions?.length) return false;
  if (paths < 2 || operations.length < 3) return false;
  return operations.every((op) => (op.kind === "call" ? op.target : op.kind) === mechanism);
}

export const advisories = Effect.fnUntraced(function* (result: ObligationAssessment) {
  const support = "proof" in result ? result.proof.trace.value.support : result.support;
  if (!support || typeof support !== "object" || !("advisories" in support)) return [];
  const steps = yield* Schema.decodeUnknownEffect(Schema.Array(Advisory), {
    onExcessProperty: "error",
  })(support.advisories).pipe(Effect.mapError(ioError));
  for (const step of steps) {
    if (step.kind !== "example" && !validReferences(step))
      return yield* new CliIoError({ message: "Invalid preview advice" });
  }
  return steps.map((step) => ({ ...step, source: result.id }));
});
