import { Effect } from "effect";
import { hashBytes } from "../snapshot/index.ts";
import type { Capture } from "../sandbox/index.ts";
import type { ProbeStore } from "./types.ts";
import { sanitize, type Artifact } from "./receipt.ts";
import { invalid } from "./errors.ts";

function cleaned(stream: Capture) {
  const original = new TextDecoder("utf-8", { ignoreBOM: true }).decode(stream.bytes);
  const sanitized = sanitize(original);
  if (original === sanitized && !original.includes("\uFFFD"))
    return { bytes: stream.bytes, redacted: false };
  const bytes = new Uint8Array(stream.bytes.length).fill(32);
  new TextEncoder().encodeInto(sanitized, bytes);
  return { bytes, redacted: true };
}
export const artifact = Effect.fn("tenet.tools.artifact")(function* (
  store: ProbeStore,
  stream: Capture,
) {
  const { bytes, redacted } = cleaned(stream);
  const digest = hashBytes(bytes);
  if ((yield* store.put(bytes)) !== digest) return yield* invalid("Artifact object hash mismatch");
  return {
    digest,
    kept: bytes.length,
    total: stream.total,
    truncated: stream.truncated,
    redacted,
  } satisfies Artifact;
});

export function decodeStream(stream: Capture, gaps: string[]) {
  const end = stream.truncated ? stream.bytes.lastIndexOf(10) + 1 : stream.bytes.length;
  if (stream.truncated) gaps.push("Truncated tool output");
  return Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(stream.bytes.subarray(0, end)),
    catch: () => invalid("Invalid UTF-8 output"),
  }).pipe(
    Effect.catch((e) => {
      gaps.push(e.message);
      return Effect.succeed("");
    }),
  );
}
