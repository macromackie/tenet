import { Effect } from "effect";
import { type Digest, type Json, type Snapshot, jsonBytes } from "../../snapshot/index.ts";
import type { Limits } from "../../tools/index.ts";
import { Proofs } from "../history/identity.ts";
import type { Run } from "./dispatch.ts";
import { problem, failure, parse } from "../evidence/check-errors.ts";
import type { RunStoreShape } from "../history/run-store.ts";
import { disclosure, privateInput } from "../evidence/disclosure.ts";

type Sink = Pick<RunStoreShape, "put" | "putSources">;
function put(store: Sink, value: Json) {
  return store.put(jsonBytes(value));
}

const snapshot = Effect.fn("tenet.check.stageSnapshot")(function* (
  store: Sink,
  view: Snapshot,
  sensitive: ReturnType<typeof disclosure>,
  sources: Digest[],
  phases: Run["phases"],
) {
  const files = new Map<Digest, Uint8Array>();
  let size = 0;
  for (const { entry, path } of view.manifest.members) {
    if (!entry) continue;
    const action = sensitive(path, entry.hash);
    if (action === "skip") continue;
    const data = yield* view.bytes(entry.hash).pipe(Effect.mapError(failure));
    if (action === "refuse" || privateInput(path, data))
      return yield* problem("Refusing to retain sensitive source: " + path, "disclosure");
    if (action === "inspect") continue;
    files.set(entry.hash, data);
    size += data.byteLength;
    phases.bytes += data.byteLength;
    if (size >= 8 * 1024 * 1024) {
      sources.push(yield* store.putSources(files));
      files.clear();
      size = 0;
    }
  }
  if (files.size) sources.push(yield* store.putSources(files));
  return yield* put(store, view.manifest);
});
const stageReplay = Effect.fnUntraced(function* (run: Run) {
  const { store, previous } = run;
  if (previous?.seal.requestDigest !== run.requestDigest || !store.verifiedProof?.(previous))
    return;
  const { plan, menu, proofs } = previous.seal;
  const raw = yield* previous.get(proofs);
  const { sources, verifier, base, head, seed, policy } = yield* parse(Proofs, raw);
  if (!sources) return;
  const ids = [plan, menu, proofs, base, head, policy.base, policy.head, verifier, ...sources];
  if (seed) ids.push(seed);
  yield* store.stage(run.lease, ids);
  return { plan, menu, proofs };
});
export const stage = Effect.fn("tenet.check.stage")(function* (
  run: Run,
  limits: Limits,
  replayed: string | null,
) {
  const reused = replayed ? yield* stageReplay(run) : null;
  if (reused) return reused;
  const { project, verifier, store } = run;
  const sensitive = disclosure();
  const sources: Digest[] = [];
  const staged = new Map<Digest, Digest>();
  const stageView = Effect.fnUntraced(function* (view: Snapshot) {
    const prior = staged.get(view.id);
    if (prior) return prior;
    const id = yield* snapshot(store, view, sensitive, sources, run.phases);
    staged.set(view.id, id);
    return id;
  });
  const proofs: Proofs = {
    sources,
    ...(run.recheck ? { recheck: run.recheck.binding } : {}),
    trust: verifier.trust,
    limits,
    base: yield* stageView(project.base.snapshot),
    seed: project.seed ? yield* stageView(project.seed.snapshot) : null,
    head: yield* stageView(project.head.snapshot),
    policy: {
      base: yield* put(store, project.base.policy),
      head: yield* put(store, project.head.policy),
    },
    verifier: yield* put(store, verifier),
  };
  return {
    plan: yield* put(store, run.plan),
    menu: yield* put(store, run.menu),
    proofs: yield* put(store, proofs),
  };
});
export type Staged = Effect.Success<ReturnType<typeof stage>>;
