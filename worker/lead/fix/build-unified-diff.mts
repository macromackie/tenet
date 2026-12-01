import { DIFF_CONTEXT_LINES } from './constants.mts';
import type { PatchedFiles } from './types.mts';

/** Input of `buildUnifiedDiff`. */
type BuildUnifiedDiffInput = { readonly files: PatchedFiles };

type BuildFileDiffInput = { readonly after: string; readonly before: string; readonly path: string };
type ReadSpanInput = { readonly next: readonly string[]; readonly old: readonly string[] };
type Span = { readonly prefix: number; readonly suffix: number };

/** Input of `countSharedPrefix`: the old and new lines of one file, as for `readSpan`. */
type CountSharedPrefixInput = ReadSpanInput;

/** How many leading lines two line lists share. */
function countSharedPrefix({ next, old }: CountSharedPrefixInput): number {
  let count = 0;

  while (count < old.length && count < next.length && old[count] === next[count]) {
    count += 1;
  }

  return count;
}

/** How many lines the two lists share at the start, and after that at the end. */
function readSpan({ next, old }: ReadSpanInput): Span {
  const prefix = countSharedPrefix({ next, old });
  const oldRest = old.slice(prefix).toReversed();
  const nextRest = next.slice(prefix).toReversed();
  const suffix = countSharedPrefix({ next: nextRest, old: oldRest });

  return { prefix, suffix };
}

type BuildHeaderInput = { readonly added: number; readonly context: number; readonly removed: number; readonly start: number };

/** The hunk header: where the hunk starts and how many lines it spans, before and after. */
function buildHeader({ added, context, removed, start }: BuildHeaderInput): string {
  const first = String(start + 1);

  return `@@ -${first},${String(context + removed)} +${first},${String(context + added)} @@`;
}

/** One file's diff: a single hunk from the first changed line to the last, with context around it. */
function buildFileDiff({ after, before, path }: BuildFileDiffInput): string {
  const old = before.split('\n');
  const next = after.split('\n');
  const { prefix, suffix } = readSpan({ next, old });
  const start = Math.max(0, prefix - DIFF_CONTEXT_LINES);
  const lead = old.slice(start, prefix).map((line) => ` ${line}`);
  const removed = old.slice(prefix, old.length - suffix).map((line) => `-${line}`);
  const added = next.slice(prefix, next.length - suffix).map((line) => `+${line}`);
  const trail = old.slice(old.length - suffix, old.length - suffix + DIFF_CONTEXT_LINES).map((line) => ` ${line}`);
  const header = buildHeader({ added: added.length, context: lead.length + trail.length, removed: removed.length, start });

  return [`--- a/${path}`, `+++ b/${path}`, header, ...lead, ...removed, ...added, ...trail, ''].join('\n');
}

/**
 * Builds a unified diff of patched files for display. It is dependency-free and not minimal: each file gets one hunk
 * that spans from its first changed line to its last.
 */
export function buildUnifiedDiff({ files }: BuildUnifiedDiffInput): string {
  const changed = [...files].filter(([, file]) => file.after !== file.before);
  const diffs = changed.map(([path, file]) => buildFileDiff({ ...file, path }));

  return diffs.join('');
}
