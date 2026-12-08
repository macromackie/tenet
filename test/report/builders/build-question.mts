/** Builds a `QuestionReport` fixture with the default behavior-change options. */
import type { Question, QuestionReport } from 'tenet/report';

/** Input of `buildQuestion`. */
type BuildQuestionInput = {
  readonly askedBy?: Question['asked_by'];
  readonly contract: string;
  readonly detail?: string;
  readonly id: string;
  readonly kind?: Question['kind'];
  readonly line?: number;
  readonly path?: string;
  readonly text: string;
};

type OptionalDetail = { readonly detail?: string };
type OptionalLine = { readonly line?: number };
type OptionalPath = { readonly path?: string };

const DEFAULT_OPTIONS = [
  {
    effect: { do: 'state', sentence: 'An empty input throws EmptyInput.' },
    key: 'y',
    label: 'intended: update the clause',
  },
  {
    effect: { do: 'fix' },
    key: 'n',
    label: 'not intended: restore the old behavior',
  },
] as const satisfies Question['options'];

function pickDetail({ detail }: BuildQuestionInput): OptionalDetail {
  if (detail !== undefined) {
    return { detail };
  }

  return {};
}

function pickLine({ line }: BuildQuestionInput): OptionalLine {
  if (line !== undefined) {
    return { line };
  }

  return {};
}

function pickPath({ path }: BuildQuestionInput): OptionalPath {
  if (path !== undefined) {
    return { path };
  }

  return {};
}

/** Builds a `QuestionReport` with default keeper behavior-change options and optional detail/path/line. */
export function buildQuestion(input: BuildQuestionInput): QuestionReport {
  const { askedBy = 'keeper', contract, id, kind = 'behavior_change', text } = input;

  return {
    asked_by: askedBy,
    contract,
    id,
    kind,
    options: DEFAULT_OPTIONS,
    text,
    ...pickDetail(input),
    ...pickLine(input),
    ...pickPath(input),
  };
}
