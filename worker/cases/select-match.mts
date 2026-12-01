import { Option } from 'effect';
import { buildEditError } from './edit-diagnostics.mts';
import { type MatchSpan, type TextEdit, TextEditError } from './text-edit-error.mts';

const LINE_DISAMBIGUATION_WINDOW = 15;

type SelectHintInput<Span extends MatchSpan> = Readonly<{
  edit: TextEdit;
  matches: readonly Span[];
}>;

type SelectUniqueMatchInput<Span extends MatchSpan> = Readonly<{
  current: string;
  edit: TextEdit;
  matches: readonly Span[];
}>;

type SelectByLineInput<Span extends MatchSpan> = Readonly<{
  matches: readonly Span[];
  targetLine: number;
}>;

function selectByLine<Span extends MatchSpan>({
  matches,
  targetLine,
}: SelectByLineInput<Span>): Option.Option<Span> {
  const exact = matches.filter((match) => match.line === targetLine);

  const [onlyExact] = exact;

  if (exact.length === 1) {
    return Option.fromUndefinedOr(onlyExact);
  }

  const nearby = matches.filter(
    (match) => Math.abs(match.line - targetLine) <= LINE_DISAMBIGUATION_WINDOW,
  );

  const [onlyNearby] = nearby;

  if (nearby.length === 1) {
    return Option.fromUndefinedOr(onlyNearby);
  }

  return Option.none();
}

/** Input of `selectByHint`: the edit and its matches. */
type SelectByHintInput<Span extends MatchSpan> = SelectHintInput<Span>;

function selectByHint<Span extends MatchSpan>({
  edit,
  matches,
}: SelectByHintInput<Span>): Option.Option<Span> {
  if (edit.occurrence !== undefined) {
    const picked = matches.at(edit.occurrence - 1);

    return Option.fromUndefinedOr(picked);
  }

  if (edit.line === undefined) {
    return Option.none();
  }

  return selectByLine({ matches, targetLine: edit.line });
}

/** Input of `assertOccurrenceInRange`: the edit and its matches. */
type AssertOccurrenceInRangeInput<Span extends MatchSpan> = SelectHintInput<Span>;

function assertOccurrenceInRange<Span extends MatchSpan>({ edit, matches }: AssertOccurrenceInRangeInput<Span>): void {
  if (edit.occurrence === undefined || edit.occurrence <= matches.length) {
    return;
  }

  const message = `occurrence ${JSON.stringify(edit.occurrence)} was asked for, but the target matched ${JSON.stringify(matches.length)} times`;

  throw new TextEditError({ message });
}

/** Pick the one match, or the one that `occurrence` or `line` names, and fail with the match lines otherwise. */
export function selectUniqueMatch<Span extends MatchSpan>({
  current,
  edit,
  matches,
}: SelectUniqueMatchInput<Span>): Span {
  const sole = matches.at(0);

  if (matches.length === 1 && sole !== undefined && edit.occurrence === undefined) {
    return sole;
  }

  assertOccurrenceInRange({ edit, matches });

  const hinted = selectByHint({ edit, matches });

  if (Option.isSome(hinted)) {
    return hinted.value;
  }

  const matchLines = matches.map((match) => match.line);

  throw buildEditError({ current, find: edit.find, kind: 'ambiguous', matchLines });
}
