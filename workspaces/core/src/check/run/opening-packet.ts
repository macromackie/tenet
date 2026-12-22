import { Effect, Struct } from "effect";
import { diff, Manifest } from "../../snapshot/index.ts";
import { hint } from "./recheck.ts";
import { brief } from "./briefing.ts";
import { parse } from "../evidence/check-errors.ts";
import type { Archive } from "../history/sealed-run.ts";
import type { RunStoreShape } from "../history/run-store.ts";
import type { Run } from "./dispatch.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";

function visiblePrevious(run: Pick<Run, "fresh" | "previous" | "verifier">) {
  return !run.fresh && run.previous?.seal.trust === run.verifier.trust ? run.previous : null;
}
function independent(
  run: Pick<Run, "recheck" | "plan">,
  doc: ChecklistDoc,
  previous: Archive | null,
) {
  const failed = new Set(
    previous?.report.claims.filter((c) => c.state === "fail").map((c) => c.id),
  );
  if (run.recheck?.previousState === "fail") for (const id of run.recheck.claims) failed.add(id);
  const open = new Set(doc.claims.filter((c) => !c.settled).map((c) => c.id));
  return run.plan.claims.flatMap((c, i) =>
    c.binding.kind === "semantic" && open.has(c.id) && failed.has(c.id) ? ["C" + (i + 1)] : [],
  );
}
export const packet = Effect.fn("tenet.check.packet")(function* (run: Run) {
  const { store, lease } = run;
  const previous = visiblePrevious(run);
  const saved = yield* store.packet?.(lease) ?? Effect.succeed(null);
  if (saved) return { digest: saved, content: new TextDecoder().decode(yield* store.get(saved)) };
  const doc = yield* run.session.snapshot();
  const open = run.session.opening?.(doc);
  const old = previous
    ? yield* parse(Manifest, yield* previous.get(previous.seal.head))
    : run.project.base.snapshot.manifest;
  const delta = diff(old, run.project.head.snapshot.manifest);
  const files = previous ? { changes: delta } : { changes: [], git: delta };
  const pointers = yield* priorPointers(previous, store);
  const content = yield* brief(
    {
      ...files,
      recheck: !!run.recheck,
      independent: independent(run, doc, previous),
      hint: hint({ request: run.recheck, plan: run.plan }),
      scope: run.plan.scope,
      prior: previous?.report ?? null,
      rows: doc.rows,
      pointers,
      ...open,
    },
    (s) => run.coordinator.count(s),
  );
  const digest = yield* store.put(new TextEncoder().encode(content));
  if (store.packet) yield* store.packet(lease, digest);
  return { digest, content };
});
function links(previous: Archive) {
  return previous.links.map((link) => ({
    run: previous.report.run,
    finding: null,
    location: null,
    ...Struct.pick(link, ["worker", "conversation", "entry", "call", "artifact"]),
  }));
}
const priorPointers = Effect.fnUntraced(function* (archive: Archive | null, store: RunStoreShape) {
  if (!archive) return [];
  const pointers = links(archive);
  for (const run of archive.origins) {
    const source = yield* store.read(run).pipe(Effect.catch(() => Effect.succeed(null)));
    if (
      source?.seal.trust === archive.seal.trust &&
      archive.report.claims.some(
        (c) => c.origin?.run === run && c.origin.manifest === source.manifest,
      )
    )
      pointers.push(...links(source));
  }
  return pointers;
});
