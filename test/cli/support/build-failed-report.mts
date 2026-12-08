/** Builds a `Report` whose run failed with a given failure code. */
import type { Command, Report } from 'tenet/report';
import { buildBaseReport } from './build-base-report.mts';

/** Input of `buildFailedReport`. */
type BuildFailedReportInput = Readonly<{
  code: string;
  command: Command;
}>;

/** Creates a failed `Report` of `command` carrying failure code `code`. */
export function buildFailedReport({ code, command }: BuildFailedReportInput): Report {
  const base = buildBaseReport({ command });
  const message = `It failed with ${code}.`;

  return {
    ...base,
    failure: { code, help: 'Do the thing.', message },
  };
}
