import { Effect, Schema } from "effect";
import {
  parse,
  problem,
  verifyReceipt,
  type Archive,
  type ChecklistDoc,
  type HistoryCitation,
} from "../check/index.ts";
import { observations, type ProbeReceipt } from "../tools/index.ts";
import { Digest, hashBytes } from "../snapshot/index.ts";
import type { History } from "./history.ts";
import { handle } from "./handles.ts";
import { page, result, slice } from "./protocol.ts";
import { redact } from "./errors.ts";

export function recorded(r: ProbeReceipt) {
  return observations(r).map(({ diagnostic, basis }) => ({ ...diagnostic, basis }));
}
export const verifiedReceipts = Effect.fnUntraced(function* (archive: Archive, doc: ChecklistDoc) {
  const receipts = new Map<Digest, ProbeReceipt>();
  for (const { target, object } of doc.settledProbes)
    receipts.set(object, yield* verifyReceipt(archive, target, object));
  return receipts;
});
const probeSource = Effect.fnUntraced(function* (h: History, r: ProbeReceipt, term?: string) {
  if (!term || redact(JSON.stringify(r)).includes(term)) return "available receipt";
  for (const id of outputs(r))
    if ((yield* artifactText(h, id)).includes(term)) return "available probe output";
  return null;
});
export const probeLinks = Effect.fnUntraced(function* (
  h: History,
  claim?: Digest,
  row?: string,
  term?: string,
) {
  const matches = [];
  for (const [receipt, r] of h.receipts) {
    const ids = new Set(
      h.doc.evidence.filter((e) => e.receipt === receipt && !e.origin).map((e) => e.claim),
    );
    const claims = h.doc.claims.filter((c) => ids.has(c.id));
    if (claim && !ids.has(claim)) continue;
    if (row && !claims.some((c) => c.row === row)) continue;
    const source = yield* probeSource(h, r, term);
    if (!source) continue;
    matches.push({
      kind: "probe",
      source,
      available: outputs(r),
      receipt,
      tool: r.adapter,
      diagnostics: recorded(r).length,
      claims: claims.map((c) => handle(h.doc.claims, c.id)),
    });
  }
  return matches;
});
export function outputs(r: ProbeReceipt) {
  return [r.stdout, r.stderr].flatMap((a) => (a ? [a.digest] : []));
}
function citation(
  h: History,
  receipt: Digest,
  finding: string | null,
  artifact: Digest,
): HistoryCitation {
  const focus = h.doc.findings.find((f) => f.id === finding && f.confirmedBy.includes(receipt));
  return {
    run: h.doc.run,
    finding: focus?.id ?? null,
    location: focus?.location ?? null,
    worker: null,
    conversation: null,
    entry: null,
    call: null,
    artifact,
  };
}
export const readReceipt = Effect.fnUntraced(function* (
  h: History,
  receipt: Digest,
  input: { artifact?: Digest; cursor?: number },
  viewed: Map<string, HistoryCitation>,
  finding: string | null,
) {
  const r = h.receipts.get(receipt);
  if (!r) return yield* problem("Unknown receipt");
  const artifacts = outputs(r);
  const output = input.artifact;
  if (output && !artifacts.includes(output)) return yield* problem("Unlinked probe output");
  const details = output
    ? slice(yield* artifactText(h, output), input.cursor)
    : page(recorded(r), input.cursor);
  const id = "H" + (viewed.size + 1);
  viewed.set(id, citation(h, receipt, output ? null : finding, output ?? receipt));
  return result({
    handle: id,
    source: output ? "available probe output" : "recorded probe diagnostics",
    receipt,
    adapter: r.adapter,
    inputs: r.inputs,
    exit: r.exit,
    result: r.result,
    covered: r.covered.length,
    artifacts,
    stdout: r.stdout,
    stderr: r.stderr,
    ...details,
    probeGaps: r.gaps.slice(0, 5),
  });
});

const Manifest = Schema.Struct({
  format: Schema.Literal("tenet.result/1"),
  size: Schema.Natural,
  chunks: Schema.Array(Digest),
});
const verified = Effect.fnUntraced(function* (archive: Archive, id: Digest) {
  const data = yield* archive.get(id);
  if (hashBytes(data) !== id) return yield* problem("Corrupt history artifact");
  return data;
});
export const artifactText = Effect.fnUntraced(function* (h: History, id: Digest) {
  let data = yield* verified(h.archive, id);
  if (h.doc.consultations?.some((q) => q.artifact === id)) {
    const manifest = yield* parse(Manifest, data);
    const chunks = yield* Effect.forEach(manifest.chunks, (d) => verified(h.archive, d), {
      concurrency: 4,
    });
    data = Buffer.concat(chunks);
    if (data.length !== manifest.size) return yield* problem("Incomplete archived result");
  }
  return redact(new TextDecoder().decode(data));
});
