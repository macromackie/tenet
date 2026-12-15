import type { Digest } from "../kernel/index.ts";
import type { PolicyClause } from "./policy-excerpt.ts";
import type { StoredProof } from "./proof.ts";
import type { Sealed } from "./seal.ts";

type Verified = Omit<Sealed, "bytes"> & {
  proofs: ReadonlyMap<Digest, StoredProof>;
  policies: ReadonlyMap<Digest, readonly PolicyClause[]>;
};

const handles = new WeakMap<Sealed, Verified>();

function freeze(value: unknown, seen: WeakSet<object>) {
  if (!value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  for (const child of Object.values(value)) freeze(child, seen);
  Object.freeze(value);
}

export function remember(bytes: string, input: Verified): Sealed {
  const { report, manifest, objects, proofs, policies } = structuredClone(input);
  const seen = new WeakSet<object>();
  freeze(report, seen);
  freeze(manifest, seen);
  for (const value of objects.values()) freeze(value, seen);
  for (const value of policies.values()) freeze(value, seen);
  for (const proof of proofs.values()) freeze(proof, seen);
  const sealed = Object.freeze({
    bytes,
    report,
    manifest,
    get objects() {
      return new Map(objects);
    },
  });
  handles.set(sealed, { report, manifest, objects, proofs, policies });
  return sealed;
}

export function verified(sealed: Sealed) {
  return handles.get(sealed);
}

export function verifiedProof(sealed: Sealed, key: Digest) {
  return handles.get(sealed)?.proofs.get(key);
}

export function verifiedSeal(sealed: Sealed) {
  return handles.has(sealed) ? sealed : undefined;
}
