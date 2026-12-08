/** Builds the synthetic source file for `packages/billing/src/refunds/refund.ts`. */
import type { SourceLines } from 'tenet/report';
import { buildSources } from './build-sources.mts';

/** Returns a `SourceLines` provider containing the refund function snippet at lines 40..42. */
export function buildRefundSources(): SourceLines {
  return buildSources({
    files: [
      {
        firstLine: 40,
        lines: [
          'export function refund(amount: number): number {',
          '  const cents = Math.ceil(amount);',
          '  return cents;',
        ],
        path: 'packages/billing/src/refunds/refund.ts',
      },
    ],
  });
}
