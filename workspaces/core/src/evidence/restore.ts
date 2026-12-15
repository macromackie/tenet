import { isDeepStrictEqual } from "node:util";
import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { checkProof } from "./assessment.ts";
import { verifyAuthority } from "./authority.ts";
import { decodeEvidence } from "./decode.ts";
import { type EvidenceError, EvidenceIntegrityError, integrity } from "./errors.ts";
import { findings } from "./findings.ts";
import { Manifest, sealDigest } from "./manifest.ts";
import { decodeExcerpt, type PolicyClause } from "./policy-excerpt.ts";
import { Dependencies, StoredProof } from "./proof.ts";
import { withPrior } from "./exclusions.ts";
import { Archived } from "./report.ts";
import type { Sealed } from "./seal.ts";
import { checkReport } from "./validate.ts";

const header = Effect.fnUntraced(function* (bytes: string, meta: unknown) {
  const manifest = yield* decodeEvidence(Manifest, meta);
  const report = yield* checkReport(
    yield* decodeEvidence(Schema.fromJsonString(Archived), bytes),
    manifest,
  );
  const rows = [...report.obligations, ...(manifest.comparisons ?? [])];
  const keys = new Set(rows.flatMap((row) => row.evidence));
  const { digest, ...metadata } = manifest;
  yield* integrity(digest === sealDigest(bytes, metadata, keys), "Invalid manifest digest");
  return { manifest, report, rows };
});

type Load<E, R> = (key: K.Digest) => Effect.Effect<unknown, E, R>;

const verifiedProofs = Effect.fnUntraced(function* <E, R>(
  { report, manifest, rows }: Effect.Success<ReturnType<typeof header>>,
  load: Load<E, R>,
) {
  const proofs = new Map<K.Digest, StoredProof>();
  const items = new Map(manifest.inventory.items.map((item) => [item.id, item]));
  for (const row of rows) {
    if (row.outcome === "excluded" || row.outcome === "unverified") continue;
    const item = items.get(row.id);
    if (!item || row.evidence.length !== 1)
      return yield* new EvidenceIntegrityError({ message: "Expected one proof per assessment" });
    const [key] = row.evidence;
    const raw = yield* decodeEvidence(K.Json, yield* load(key));
    yield* integrity(K.fingerprint(raw) === key, "Evidence hash mismatch");
    const proof = yield* decodeEvidence(StoredProof, raw);
    yield* checkProof(proof, manifest.inventory, item, row.outcome);
    yield* integrity(proof.trace.reused === row.reused, "Reuse flag disagrees with proof");
    yield* integrity(proof.trace.value.gap === (row.reason ?? null), "Gap disagrees with proof");
    proofs.set(key, proof);
  }
  yield* verifyAuthority(withPrior(manifest.inventory, manifest.exclusions), proofs);
  const expected = yield* findings(report.run, report.obligations, proofs, report.mode);
  yield* integrity(
    isDeepStrictEqual(report.findings, expected.findings),
    "Findings disagree with proofs",
  );
  yield* integrity(isDeepStrictEqual(manifest.links, expected.links), "Links disagree with proofs");
  return proofs;
});

const verify = Effect.fnUntraced(function* <E, R>(bytes: string, meta: unknown, load: Load<E, R>) {
  const data = yield* header(bytes, meta);
  const { report, manifest } = data;
  const proofs = yield* verifiedProofs(data, load);
  const objects = new Map<K.Digest, K.Json>(proofs);
  for (const { trace } of proofs.values()) {
    const key = trace.deps;
    if (objects.has(key)) continue;
    const deps = yield* decodeEvidence(Dependencies, yield* load(key));
    yield* integrity(K.fingerprint(deps) === key, "Dependency manifest hash mismatch");
    objects.set(key, deps);
  }
  const { policyExcerpt: head, basePolicyExcerpt: base, inventory } = manifest;
  const policies = new Map<K.Digest, readonly PolicyClause[]>();
  if (head) {
    const legacy = base ? undefined : inventory.basePolicy;
    const excerpt = yield* decodeExcerpt(yield* load(head), inventory.policy, head, legacy);
    objects.set(head, excerpt);
    policies.set(excerpt.policy, excerpt.clauses);
  }
  if (base) {
    const raw = base === head ? objects.get(base) : yield* load(base);
    const excerpt = yield* decodeExcerpt(raw, inventory.basePolicy, base);
    objects.set(base, excerpt);
    policies.set(excerpt.policy, excerpt.clauses);
  }
  return { report, manifest, objects, proofs, policies };
});

export const verifiedEvidence = Effect.fnUntraced(function* (sealed: Sealed) {
  const data = yield* verify(sealed.bytes, sealed.manifest, (key) =>
    Effect.succeed(sealed.objects.get(key)),
  );
  yield* integrity(
    isDeepStrictEqual(sealed.report, data.report),
    "Report differs from sealed bytes",
  );
  return data;
});

export const restore = Effect.fn("tenet.evidence.restore")(function* <E, R>(
  bytes: string,
  meta: unknown,
  load: Load<E, R>,
): Effect.fn.Return<Sealed, EvidenceError | E, R> {
  const { report, manifest, objects } = yield* verify(bytes, meta, load);
  return { report, bytes, manifest, objects };
});
