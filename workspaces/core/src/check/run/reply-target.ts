import { Effect } from "effect";
import type { Archive } from "../history/sealed-run.ts";
import type { RecheckBinding, Request } from "../history/identity.ts";
import { Coordinator } from "./coordination.ts";
import { RunStore, type RunStoreShape } from "../history/run-store.ts";
import { parse, problem } from "../evidence/check-errors.ts";
import { ChecklistDoc } from "../checklist/checklist-document.ts";
import type { CheckReport } from "../history/report-schemas.ts";
import { outcome } from "../checklist/rollup.ts";

export const document = Effect.fnUntraced(function* ({
  store,
  archive,
}: {
  store: RunStoreShape;
  archive: Archive;
}) {
  return (
    store.verifiedProof?.(archive)?.doc ??
    (yield* parse(ChecklistDoc, yield* archive.get(archive.seal.document)))
  );
});
function select({ doc, handle }: { doc: ChecklistDoc; handle: string }) {
  const finding = doc.findings.find((f) => f.id === handle);
  const claim = handle.startsWith("C") ? doc.claims[Number(handle.slice(1)) - 1] : undefined;
  return {
    claims: finding?.claims ?? (claim ? [claim.id] : []),
    findingFingerprint: finding?.fingerprint ?? null,
  };
}
function hintText({ coordinator, raw }: { coordinator: typeof Coordinator.Service; raw: string }) {
  return (coordinator.sanitize?.(raw) ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .trim()
    .slice(0, 512);
}
export const resolveReply = Effect.fnUntraced(function* (request: Request) {
  const reply = request.reply;
  if (!reply) return { req: request, source: null };
  const [run = "", handle = ""] = reply.target.split("/");
  const store = yield* RunStore;
  const coordinator = yield* Coordinator;
  const archive = yield* store
    .read(run)
    .pipe(Effect.mapError(() => problem("Cannot verify sealed run " + run + ".")));
  if (archive.seal.trust !== coordinator.verifier.trust || archive.missing.length)
    return yield* problem("Unavailable or untrusted run " + run);
  const doc = yield* document({ store, archive });
  const { claims, findingFingerprint } = select({ doc, handle });
  if (!claims.length) return yield* problem("Unknown recheck target " + reply.target);
  const message = hintText({ coordinator, raw: reply.message });
  const { comparison } = doc.activity;
  const base = comparison === "HEAD" ? null : comparison;
  const req = { ...request, scope: archive.report.scope, base };
  const required = doc.claims.filter((c) => claims.includes(c.id)).flatMap((c) => c.required);
  const triggers = doc.findings
    .filter((f) => f.claims.some((id) => claims.includes(id)))
    .map(({ claims, location }) => ({ claims, location }));
  const source = {
    previousState: outcome(doc.claims.filter((c) => claims.includes(c.id))),
    triggers,
    required,
    archive,
    doc,
    claims,
    message,
    target: reply.target,
    findingFingerprint,
  };
  return { req, source };
});
export type Source = NonNullable<Effect.Success<ReturnType<typeof resolveReply>>["source"]>;
export type RecheckRequest = Source & {
  binding: RecheckBinding;
  inputsChanged: boolean;
  challenges: number;
  stop?: CheckReport;
  escalation?: Archive;
  recent?: Pick<Source, "doc" | "archive">;
};
