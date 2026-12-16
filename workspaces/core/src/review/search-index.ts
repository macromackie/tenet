import { Effect } from "effect";
import { fingerprint, type Digest, type Snapshot } from "../snapshot/index.ts";
import {
  matcher,
  searchDomain,
  searchVersion,
  type Match,
  type ReviewJob,
  type SearchSpec,
} from "../check/index.ts";
import { lines, location, selectLines, type Range, type Source } from "./ranges.ts";

type Scan = { ranges: Range[]; items: { path: string }[]; gaps: string[] };
type Index = {
  files: Map<Digest, Effect.Effect<Source | null>>;
  queries: Map<Digest, Effect.Effect<Scan>>;
};
const indexes = new WeakMap<ReviewJob, Index>();
function index(job: ReviewJob) {
  const found = indexes.get(job);
  if (found) return found;
  const result: Index = { files: new Map(), queries: new Map() };
  indexes.set(job, result);
  return result;
}
const cached = Effect.fnUntraced(function* <T>(
  map: Map<Digest, Effect.Effect<T>>,
  key: Digest,
  load: Effect.Effect<T>,
  limit: number,
) {
  const hit = map.get(key);
  if (hit) return yield* hit;
  const memo = yield* Effect.cached(load);
  const value = map.getOrInsert(key, memo);
  const oldest = map.keys().next().value;
  if (oldest && map.size > limit) map.delete(oldest);
  return yield* value.pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        if (map.get(key) === value) map.delete(key);
      }),
    ),
  );
});

export function contents(snapshot: Snapshot, path: string) {
  const entry = snapshot.projectedFile(path);
  if (!entry || entry.mode === "symlink") return Effect.succeed(null);
  return snapshot.bytes(entry.hash).pipe(
    Effect.flatMap((data) =>
      Effect.try({
        try: () =>
          data.includes(0)
            ? null
            : new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(data),
        catch: () => null,
      }),
    ),
    Effect.catch(() => Effect.succeed(null)),
  );
}

function snippet(data: Source, path: string, hash: Digest, hit: Match, context: number) {
  const match = location(path, data, hit.start, hit.end);
  const start = Math.max(1, match.line - context),
    end = match.endLine + context;
  const { ranges, gaps } = selectLines(data, path, hash, start, end);
  const range = ranges[0];
  if (gaps.length || !range) return;
  return { ...range, match };
}
function indexLines(text: string | null) {
  return text === null || Buffer.byteLength(text) > 1048576 ? null : lines(text);
}
function addMatch(result: Scan, range: Range | undefined, path: string) {
  if (range) result.ranges.push(range);
  else result.gaps.push("Withheld match in " + path);
  return 256 + (range?.text.length ?? 0);
}
const scan = Effect.fnUntraced(function* (
  job: ReviewJob,
  spec: SearchSpec,
  find: import("../check/index.ts").Matcher,
) {
  const snapshot = job.project[spec.side].snapshot;
  const result: Scan = { ranges: [], items: [], gaps: [] };
  let budget = 16 * 1024 * 1024,
    output = 0;
  for (const { path, entry } of searchDomain(snapshot, spec)) {
    yield* Effect.yieldNow;
    if (!entry || entry.mode === "symlink") {
      result.gaps.push("Unavailable " + path);
      continue;
    }
    if (spec.mode === "glob") {
      result.items.push({ path });
      continue;
    }
    const read = Effect.suspend(() => contents(snapshot, path)).pipe(Effect.map(indexLines));
    const data = yield* cached(index(job).files, entry.hash, read, 16);
    if (!data) {
      result.gaps.push("Unavailable or over 1 MiB " + path);
      continue;
    }
    budget -= Buffer.byteLength(data.text);
    if (budget < 0) {
      result.gaps.push("Search input budget reached");
      break;
    }
    for (const hit of find(data.text)) {
      const range = snippet(data, path, entry.hash, hit, spec.context ?? 0);
      output += addMatch(result, range, path);
      if (output > 2 * 1024 * 1024) {
        result.gaps.push("Search output budget reached");
        return result;
      }
    }
  }
  return result;
});
export const search = Effect.fn("tenet.review.search")(function* (
  job: ReviewJob,
  spec: SearchSpec,
) {
  const find = yield* matcher(spec);
  const key = fingerprint([searchVersion, job.project[spec.side].snapshot.id, spec]);
  return yield* cached(index(job).queries, key, scan(job, spec, find), 8);
});
