/** Builds an empty report for the `my-app` test project. */
import { createReport, type Command, type Report } from 'tenet/report';

/** Input of `buildReport`. */
type BuildReportInput = { readonly command: Command; readonly contracts: number };

/** Builds an empty `tenet.report/1` report for `my-app` with `contracts` contracts. */
export function buildReport({ command, contracts }: BuildReportInput): Report {
  return createReport({
    command,
    project: { contracts, name: 'my-app', packs: ['typescript'], root: '/work/my-app' },
  });
}
