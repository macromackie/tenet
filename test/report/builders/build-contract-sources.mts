/** Builds the synthetic malformed `CONTRACT.md` source for the document-failure screen. */
import type { SourceLines } from 'tenet/report';
import { buildSources } from './build-sources.mts';

/** Returns a `SourceLines` provider containing the malformed `api-timeouts` contract frontmatter. */
export function buildContractSources(): SourceLines {
  return buildSources({
    files: [
      {
        firstLine: 1,
        lines: [
          '---',
          'name: api-timeouts',
          'description: Timeouts of the API client.',
          'govern:',
          '  - src/**',
        ],
        path: 'packages/api/.contracts/api-timeouts/CONTRACT.md',
      },
    ],
  });
}
