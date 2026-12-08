/** Builds the synthetic source file for `packages/api/src/timeouts.ts`. */
import type { SourceLines } from 'tenet/report';
import { buildSources } from './build-sources.mts';

/** Returns a `SourceLines` provider containing `resolveTimeout` at lines 40..41. */
export function buildTimeoutSources(): SourceLines {
  return buildSources({
    files: [
      {
        firstLine: 40,
        lines: [
          'export function resolveTimeout(opts: Options): number {',
          '  const ms = opts.timeout || DEFAULT_MS',
        ],
        path: 'packages/api/src/timeouts.ts',
      },
    ],
  });
}
