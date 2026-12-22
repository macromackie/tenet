import { Effect, Option, Schema as S } from "effect";
import * as git from "../../snapshot/index.ts";
import { extractorVersion } from "../../graph/index.ts";
import type { Project } from "../policy/project-view.ts";
import { CachedWindows, type Windows } from "./trend-schema.ts";

const decode = S.decodeUnknownOption(CachedWindows, { onExcessProperty: "error" });
const encode = S.encodeEffect(CachedWindows);
const producer = git.fingerprint(["test-trends/1", Bun.version]);
const extractor = git.fingerprint(["trend-classifier/1", extractorVersion]);

function cacheable(head: string, history?: git.ChangeWindow) {
  if (!history) return true;
  const { digest, ...body } = history;
  if (body.partial || body.gaps.length || body.head !== head) return false;
  return git.fingerprint(["history/1", body]) === digest;
}

function restore(bytes: Uint8Array | null, id: git.DerivedSummaryIdentity, digest?: git.Digest) {
  if (!bytes) return;
  const saved = decode(new TextDecoder().decode(bytes));
  if (Option.isNone(saved)) return;
  const { windows, seal } = saved.value;
  if (digest && digest !== windows.history) return;
  return seal === git.fingerprint([id, windows]) ? windows : undefined;
}

export const trendCache = Effect.fnUntraced(function* (
  project: Project,
  history?: git.ChangeWindow,
) {
  const head = project.revision.headSha;
  const service = yield* Effect.serviceOption(git.DerivedSummaryStore);
  if (!head || Option.isNone(service) || project.comparisonGaps.length || !cacheable(head, history))
    return;
  const store = service.value;
  const key = git.fingerprint([head, project.head.policy.digest, extractor]);
  const identity = { schema: "tenet.analysis/1", key, producer, extractor } as const;
  const bytes = yield* store.read(identity).pipe(Effect.orElseSucceed(() => null));
  const hit = restore(bytes, identity, history?.digest);
  store.observe?.("trends", hit ? "hit" : "miss");
  if (hit) return { windows: hit };
  const save = Effect.fnUntraced(function* (windows: Windows) {
    if (!store.write) return;
    const text = yield* encode({ windows, seal: git.fingerprint([identity, windows]) });
    yield* store.write(identity, new TextEncoder().encode(text));
  });
  return { save };
});
