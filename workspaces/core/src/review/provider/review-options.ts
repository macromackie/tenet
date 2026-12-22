import { Context, Layer, Schema as S } from "effect";
import type { Api, SimpleStreamOptions, StreamFunction } from "@earendil-works/pi-ai";
import { Choice } from "../../check/index.ts";
import { Digest } from "../../snapshot/index.ts";
export type StreamFn = StreamFunction<Api, SimpleStreamOptions>;
const route = S.Struct({ ...Choice.fields, provider: S.Literal("openrouter") });
export const ReviewOptions = S.Struct({
  coordinator: route,
  worker: route,
  pinWorkerEffort: S.optionalKey(S.Boolean),
  limits: S.Struct({
    maxTokens: S.Natural,
    maxUsd: S.Finite.check(S.isGreaterThanOrEqualTo(0)),
    maxWallMs: S.Natural,
    maxCalls: S.Natural,
    maxSpawns: S.Natural,
    maxConcurrency: S.Natural.check(S.isGreaterThan(0)),
  }),
  trust: Digest,
});
export type ReviewOptions = typeof ReviewOptions.Type;
export type ReviewProvider = {
  readonly stream?: StreamFn;
  readonly endpoint?: string;
  readonly stallTimeoutMs?: number;
};
export class ReviewProviderService extends Context.Service<ReviewProviderService, ReviewProvider>()(
  "tenet/review/Provider",
) {}
export function reviewProviderLayer(provider: ReviewProvider = {}) {
  return Layer.succeed(ReviewProviderService, provider);
}
