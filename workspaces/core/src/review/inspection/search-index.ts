import { Effect } from "effect";
import { bounded } from "./cache.ts";
import type { Digest, Snapshot } from "../../snapshot/index.ts";
import { prepareSearch, type ReviewJob, type SearchSpec } from "../../check/index.ts";
import { lines, location, selectLines, type Range, type Source } from "../journal/ranges.ts";

type Scan = { ranges: Range[]; items: { path: string }[]; gaps: string[] };
function sourceBytes(data: Source | null) {
  return data ? 256 + data.text.length * 2 + data.offsets.length * 24 + data.unsafe.size * 48 : 64;
}
function scanBytes(scan: Scan) {
  let bytes = 256;
  for (const r of scan.ranges) bytes += 512 + 2 * (r.text.length + r.location.path.length);
  for (const item of scan.items) bytes += 64 + item.path.length * 2;
  for (const gap of scan.gaps) bytes += 64 + gap.length * 2;
  return bytes;
}
const indexes = new WeakMap<ReviewJob, ReturnType<typeof createIndex>>();
function createIndex() {
  return {
    policies: bounded<ReturnType<typeof selectLines>>(512, 8 * 1024 * 1024, (value) =>
      scanBytes({ ...value, items: [] }),
    ),
    large: bounded(16, 16 * 1024 * 1024, sourceBytes),
    files: bounded<Source | null | "large">(8192, 64 * 1024 * 1024, (v) =>
      v === "large" ? 64 : sourceBytes(v),
    ),
    queries: bounded(512, 16 * 1024 * 1024, scanBytes),
  };
}
function index(job: ReviewJob) {
  return indexes.getOrInsertComputed(job, createIndex);
}
const decoder = new TextDecoder("utf8", { fatal: true, ignoreBOM: true });
export const indexedFile = Effect.fnUntraced(function* (
  job: ReviewJob,
  snapshot: Snapshot,
  path: string,
  searchOnly = false,
) {
  const entry = snapshot.projectedFile(path);
  if (!entry || entry.mode === "symlink") return null;
  const { files, large } = index(job);
  const read = Effect.suspend(() => snapshot.bytes(entry.hash)).pipe(
    Effect.catch(() => Effect.succeed(null)),
  );
  const decode = (data: Uint8Array | null) =>
    Effect.try({
      try: () => (!data || data.includes(0) ? null : lines(decoder.decode(data))),
      catch: () => null,
    }).pipe(Effect.catch(() => Effect.succeed(null)));
  const value = yield* files(
    entry.hash,
    read.pipe(
      Effect.flatMap((data): Effect.Effect<Source | null | "large"> =>
        data && data.length > 1048576 ? Effect.succeed("large" as const) : decode(data),
      ),
    ),
  );
  if (value !== "large") return value;
  if (searchOnly) return null;
  return yield* large(entry.hash, read.pipe(Effect.flatMap(decode)));
});

export function policyLines(job: ReviewJob, data: Source, path: string, hash: Digest) {
  return index(job).policies(
    hash + "/" + path,
    Effect.sync(() => selectLines(data, path, hash, 1, Infinity)),
  );
}
function snippet(
  data: Source,
  path: string,
  hash: Digest,
  hit: { start: number; end: number },
  context: number,
) {
  const match = location(path, data, hit.start, hit.end);
  const start = Math.max(1, match.line - context),
    end = match.endLine + context;
  const { ranges, gaps } = selectLines(data, path, hash, start, end);
  const range = ranges[0];
  if (gaps.length || !range) return;
  return { ...range, match };
}
function addMatch(result: Scan, range: Range | undefined, path: string) {
  if (range) result.ranges.push(range);
  else result.gaps.push("Withheld match in " + path);
  return 256 + (range?.text.length ?? 0);
}
function available<T extends { mode: string }>(entry: T | null): entry is T {
  return !!entry && entry.mode !== "symlink";
}
const scan = Effect.fnUntraced(function* ({
  job,
  spec,
  query: { find, domain },
}: {
  job: ReviewJob;
  spec: SearchSpec;
  query: Effect.Success<ReturnType<typeof prepareSearch>>;
}) {
  const snapshot = job.project[spec.side].snapshot;
  const result: Scan = { ranges: [], items: [], gaps: [] };
  let budget = 16 * 1024 * 1024,
    output = 0;
  let visited = 0;
  for (const { path, entry } of domain()) {
    if (++visited % 32 === 0) yield* Effect.yieldNow;
    if (!available(entry)) {
      result.gaps.push("Unavailable " + path);
      continue;
    }
    if (spec.mode === "glob") {
      result.items.push({ path });
      continue;
    }
    const data = yield* indexedFile(job, snapshot, path, true);
    if (!data) {
      result.gaps.push("Unavailable or over 1 MiB " + path);
      continue;
    }
    budget -= data.size;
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
  const query = yield* prepareSearch({ snapshot: job.project[spec.side].snapshot, spec });
  return yield* index(job).queries(query.key, scan({ job, spec, query }));
});
