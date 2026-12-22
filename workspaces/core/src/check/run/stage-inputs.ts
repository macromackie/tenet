import { Effect } from "effect";
import { capture, type Digest, type Json, type Snapshot } from "../../snapshot/index.ts";
import type { Limits } from "../../tools/index.ts";
import { Proofs } from "../history/identity.ts";
import type { Run } from "./dispatch.ts";
import { problem, failure, parse } from "../evidence/check-errors.ts";
import type { RunStoreShape } from "../history/run-store.ts";
import { disclosure, privateInput } from "../evidence/disclosure.ts";

type Sink = Pick<RunStoreShape, "put" | "putSources">;
const encoder = new TextEncoder();

function isList(value: Json): value is readonly Json[] {
  return Array.isArray(value);
}

// Preserve jsonBytes ordering while keeping JSON.stringify on its native fast
// path for large plans and policies. Null prototypes preserve keys like __proto__.
function ordered(value: Json): Json {
  if (!value || typeof value !== "object") return value;
  if (isList(value)) return value.map(ordered);
  const result: Record<string, Json> = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item !== undefined) result[key] = ordered(item);
  }
  return result;
}

function put(store: Sink, value: Json) {
  return store.put(encoder.encode(JSON.stringify(ordered(value))));
}

// Match jsonBytes key order without sorting thousands of identical records.
function manifestBytes({ id, members, schema }: Snapshot["manifest"]) {
  const rows = members.map(({ entry, lane, path }) => ({
    entry: entry && { hash: entry.hash, mode: entry.mode },
    lane,
    path,
  }));
  return encoder.encode(JSON.stringify({ id, members: rows, schema }));
}

const decoder = new TextDecoder();
function sensitiveFile(action: string, path: string, data: Uint8Array) {
  if (action === "refuse") return true;
  // disclosure checks environment paths before deduplication. Only a key
  // marker or an authorization header can trigger the content checks.
  return /-----begin |authorization\s*:/iu.test(decoder.decode(data)) && privateInput(path, data);
}

function generatedFiles(view: Snapshot) {
  const files = new Map<Digest, Uint8Array | undefined>();
  for (const { entry, lane } of view.manifest.members)
    if (lane === "generated" && entry) files.set(entry.hash, undefined);
  return files;
}

function rememberGenerated(
  files: ReturnType<typeof generatedFiles>,
  hash: Digest,
  data: Uint8Array,
) {
  if (files.has(hash)) files.set(hash, data);
}

const snapshot = Effect.fn("tenet.check.stageSnapshot")(function* (
  store: Sink,
  view: Snapshot,
  sensitive: ReturnType<typeof disclosure>,
  generated: ReturnType<typeof generatedFiles>,
  sources: Digest[],
  phases: Run["phases"],
) {
  const files = new Map<Digest, Uint8Array>();
  const read = yield* capture.reader(view).pipe(Effect.mapError(failure));
  let size = 0;
  for (const { entry, path } of view.manifest.members) {
    if (!entry) continue;
    const action = sensitive(path, entry.hash);
    if (action === "skip") continue;
    const data = generated.get(entry.hash) ?? read(path);
    if (!data) return yield* problem("Missing snapshot input: " + path);
    if (sensitiveFile(action, path, data))
      return yield* problem("Refusing to retain sensitive source: " + path, "disclosure");
    if (action === "inspect") continue;
    rememberGenerated(generated, entry.hash, data);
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
  return yield* store.put(manifestBytes(view.manifest));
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
  const view = run.project.head.snapshot;
  const generated = generatedFiles(view);
  const stagedInputs = yield* stageInputs(run, limits, replayed, generated);
  // Keep generated inputs independently addressable, even if an earlier side owns the same bytes.
  for (const [hash, known] of generated) {
    const data = known ?? (yield* view.bytes(hash).pipe(Effect.mapError(failure)));
    if ((yield* run.store.put(data)) !== hash) return yield* problem("Changed generated input");
  }
  return stagedInputs;
});
const stageInputs = Effect.fnUntraced(function* (
  run: Run,
  limits: Limits,
  replayed: string | null,
  generated: ReturnType<typeof generatedFiles>,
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
    const id = yield* snapshot(store, view, sensitive, generated, sources, run.phases);
    staged.set(view.id, id);
    return id;
  });
  const base = yield* stageView(project.base.snapshot);
  const seed = project.seed ? yield* stageView(project.seed.snapshot) : null;
  const head = yield* stageView(project.head.snapshot);
  const policy = yield* put(store, project.base.policy);
  const proofs: Proofs = {
    sources,
    ...(run.recheck ? { recheck: run.recheck.binding } : {}),
    trust: verifier.trust,
    limits,
    base,
    seed,
    head,
    policy: {
      base: policy,
      head:
        project.base.policy.digest === project.head.policy.digest
          ? policy
          : yield* put(store, project.head.policy),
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
