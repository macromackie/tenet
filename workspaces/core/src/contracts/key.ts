import { Effect } from "effect";
import { fingerprint } from "../kernel/index.ts";
import { extractorVersion } from "../graph/index.ts";
import { previewStandards } from "./discover.ts";
import { contractsError } from "./errors.ts";
import type { MeasurementView, Project, View } from "./index.ts";
import { Mode, Scope } from "./obligation.ts";
import { ClauseFilter } from "./selection.ts";
import { decode } from "./validate.ts";

export const inventoryVersion = 1;

const inputs = Effect.fnUntraced(function* ({ runtime, snapshot }: MeasurementView) {
  const { value } = yield* runtime.run(snapshot.identity, ".");
  return value;
});

const revision = Effect.fnUntraced(function* (view: View) {
  const { policy } = view;
  return {
    snapshot: yield* inputs(view),
    policy: policy.digest,
    topology: policy.topology,
    seed: policy.ceiling_ratchet?.seed ?? null,
    packs: (previewStandards.get(policy) ?? policy.packs).map(({ id, digest }) => [id, digest]),
  };
});

// Each snapshot root commits to the ordinary tree and the entire auxiliary manifest,
// including absences. Read roots in their own runtimes to keep revision keys separate.
export const inventoryKey = Effect.fn("tenet.contracts.inventoryKey")(function* (
  project: Project,
  scope: Scope,
  mode: Mode,
  clauses?: readonly string[],
  verifier = "contracts.compile/1",
) {
  return fingerprint({
    version: inventoryVersion,
    extractorVersion,
    verifier,
    root: project.root,
    base: yield* revision(project.base),
    head: yield* revision(project.head),
    baseSha: project.baseSha ?? null,
    seed: project.seed ? yield* inputs(project.seed) : null,
    changes: project.changes,
    comparison: project.comparison ?? "base",
    scope: yield* decode(Scope, scope),
    mode: yield* decode(Mode, mode),
    clauses: clauses ? yield* decode(ClauseFilter, clauses) : null,
  });
}, Effect.mapError(contractsError));
