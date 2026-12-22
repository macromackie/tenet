import { Effect } from "effect";
import { problem, type HistoryCitation, type Evidence } from "../../check/index.ts";
import type { ProbeReceipt } from "../../tools/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import { loadResult, verified } from "../inspection/artifacts.ts";
import type { History } from "./load-archive.ts";
import { handle } from "../journal/handles.ts";
import { page, result, slice } from "../journal/protocol.ts";
import { redact } from "../journal/review-errors.ts";
import { recorded } from "../inspection/probe-receipts.ts";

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
export function observedLink(h: History, e: Evidence) {
  return h.archive.links.find(
    (l) =>
      l.conversation === e.conversation &&
      l.call === e.call &&
      l.observation === e.id &&
      l.artifact === e.excerpt &&
      h.index
        .get(l.conversation + "/" + l.entry)
        ?.model?.some((m) => m.role === "toolResult" || (m.role === "user" && !!l.delivery)),
  );
}
function citation(h: History, receipt: Digest, finding: string | null): HistoryCitation {
  const focus = h.doc.findings.find((f) => f.id === finding && f.confirmedBy.includes(receipt));
  const selected = focus?.id ?? null;
  const evidence = h.doc.evidence.find(
    (e) =>
      e.receipt === receipt &&
      !e.origin &&
      e.call &&
      e.excerpt === receipt &&
      (!focus || focus.evidence.includes(e.id)),
  );
  const link = evidence && observedLink(h, evidence);
  if (link && evidence) {
    const { worker, conversation, entry, call } = link;
    return {
      run: h.doc.run,
      finding: selected,
      worker,
      conversation,
      entry,
      call,
      artifact: receipt,
      location: evidence.location,
    };
  }
  return available(h.doc.run, receipt);
}
export function available(run: string, artifact: Digest): HistoryCitation {
  return {
    run,
    finding: null,
    location: null,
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
  viewed.set(id, output ? available(h.doc.run, output) : citation(h, receipt, finding));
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

export const artifactText = Effect.fnUntraced(function* (h: History, id: Digest) {
  const read = h.doc.consultations?.some((q) => q.artifact === id) ? loadResult : verified;
  const data = yield* read(h.archive, id);
  return redact(new TextDecoder().decode(data));
});
