/** Building `FindingReport[]` from a worker `clause` event and optional failing check output tail. */
import { Option } from 'effect';
import type { Event } from '../protocol/index.mts';
import { type DecidedBy, type FindingReport, splitLines } from '../report/index.mts';

/** Number of trailing lines kept from a failing check's raw output. */
const OUTPUT_LINES = 20;

/** Clause decision event narrowed from the protocol `Event` union. */
export type ClauseEvent = Extract<Event, { readonly event: 'clause' }>;

/** Input of `buildFindingReports`. */
type BuildFindingReportsInput = Readonly<{ directory: string; event: ClauseEvent }>;

type ExtractCheckFileInput = Readonly<{ run: readonly string[] }>;
type DescribeFoundByInput = Readonly<{ by: DecidedBy; checkFile: Option.Option<string> }>;
type TakeTailInput = Readonly<{ output: string }>;

type SynthesizeFindingInput = Readonly<{
  checkFile: Option.Option<string>;
  directory: string;
  foundBy: string;
  output: string;
}>;

type ReadCheckInput = Readonly<{ event: ClauseEvent }>;

function extractCheckFile({ run }: ExtractCheckFileInput): Option.Option<string> {
  const marker = '{assets}/';

  for (const arg of run) {
    const index = arg.indexOf(marker);

    if (index !== -1) {
      const rest = arg.slice(index + marker.length);

      return Option.some(rest);
    }
  }

  return Option.none();
}

function describeFoundBy({ by, checkFile }: DescribeFoundByInput): string {
  switch (by) {
    case 'none': {
      return 'keeper';
    }
    case 'reading': {
      return 'reading';
    }
    case 'script': {
      if (Option.isSome(checkFile)) {
        return `script ${checkFile.value}`;
      }

      return 'script';
    }
    case 'second_reader': {
      return 'second reader';
    }
  }
}

function takeOutputTail({ output }: TakeTailInput): string {
  const lines = splitLines({ text: output });
  const start = Math.max(0, lines.length - OUTPUT_LINES);
  const kept = lines.slice(start);
  const text = kept.join('\n');

  if (text.length === 0) {
    return '';
  }

  return `${text}\n`;
}

function readCheckFileOption({ event }: ReadCheckInput): Option.Option<string> {
  if (event.check === undefined) {
    return Option.none();
  }

  return extractCheckFile({ run: event.check.run });
}

function readOutputTailOption({ event }: ReadCheckInput): Option.Option<string> {
  if (event.check === undefined) {
    return Option.none();
  }

  const tail = takeOutputTail({ output: event.check.output });

  return Option.some(tail);
}

function buildSynthesizedFinding({ checkFile, directory, foundBy, output }: SynthesizeFindingInput): FindingReport {
  if (Option.isSome(checkFile)) {
    return {
      found_by: foundBy,
      label: 'the check failed',
      line: 1,
      output,
      path: `${directory}/assets/${checkFile.value}`,
    };
  }

  return { found_by: foundBy, label: 'the check failed', line: 1, output, path: `${directory}/assets` };
}

/** Converts a `ClauseEvent`'s findings into `FindingReport[]`, synthesizing a check-file finding when needed. */
export function buildFindingReports({ directory, event }: BuildFindingReportsInput): readonly FindingReport[] {
  const checkFile = readCheckFileOption({ event });
  const foundBy = describeFoundBy({ by: event.by, checkFile });
  const output = readOutputTailOption({ event });

  const findings: FindingReport[] = event.findings.map((finding) => {
    if (Option.isSome(output) && finding.observed === undefined) {
      return { ...finding, found_by: foundBy, output: output.value };
    }

    return { ...finding, found_by: foundBy };
  });

  if (findings.length === 0 && event.state === 'violated' && Option.isSome(output)) {
    const fallback = buildSynthesizedFinding({ checkFile, directory, foundBy, output: output.value });

    return [fallback];
  }

  return findings;
}
