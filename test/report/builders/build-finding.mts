/** Builds a `FindingReport` fixture at a path, line, optional columns, label, and finder. */
import type { FindingReport, Fix } from 'tenet/report';

/** Input of `buildFinding`. */
type BuildFindingInput = {
  readonly column?: number;
  readonly endColumn?: number;
  readonly expected?: string;
  readonly fix?: Fix;
  readonly foundBy: string;
  readonly label: string;
  readonly line: number;
  readonly observed?: string;
  readonly output?: string;
  readonly path: string;
};

type OptionalSpanFields = { readonly column?: number; readonly end_column?: number };
type OptionalExpected = { readonly expected?: string };
type OptionalFix = { readonly fix?: Fix };
type OptionalObserved = { readonly observed?: string };
type OptionalOutput = { readonly output?: string };

function pickSpanFields({ column, endColumn }: BuildFindingInput): OptionalSpanFields {
  if (column !== undefined && endColumn !== undefined) {
    return { column, end_column: endColumn };
  }

  if (column !== undefined) {
    return { column };
  }

  return {};
}

function pickExpected({ expected }: BuildFindingInput): OptionalExpected {
  if (expected !== undefined) {
    return { expected };
  }

  return {};
}

function pickFix({ fix }: BuildFindingInput): OptionalFix {
  if (fix !== undefined) {
    return { fix };
  }

  return {};
}

function pickObserved({ observed }: BuildFindingInput): OptionalObserved {
  if (observed !== undefined) {
    return { observed };
  }

  return {};
}

function pickOutput({ output }: BuildFindingInput): OptionalOutput {
  if (output !== undefined) {
    return { output };
  }

  return {};
}

/** Builds a `FindingReport` omitting any optional fields not provided. */
export function buildFinding(input: BuildFindingInput): FindingReport {
  return {
    found_by: input.foundBy,
    label: input.label,
    line: input.line,
    path: input.path,
    ...pickSpanFields(input),
    ...pickExpected(input),
    ...pickFix(input),
    ...pickObserved(input),
    ...pickOutput(input),
  };
}
