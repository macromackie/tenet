/** Checks the name, title, description and kind of a drafted contract. */

import { Option } from 'effect';
import type { Kind } from '../../protocol/index.mts';
import { listIf } from '../survey/index.mts';
import { MAX_DESCRIPTION_CHARS, MAX_NAME_CHARS, RESERVED_NAMES } from './constants.mts';
import type { DraftSubmission } from './types.mts';

/** Input of `checkHeader`. `takenNames` holds every contract name already in use. */
type CheckHeaderInput = {
  readonly answer: DraftSubmission;
  readonly kind: Option.Option<Kind>;
  readonly takenNames: ReadonlySet<string>;
};

type CheckLineInput = { readonly field: string; readonly text: string };

type CheckNameInput = { readonly name: string; readonly takenNames: ReadonlySet<string> };

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/v;
const LINE_BREAK = /[\r\n]/v;

function checkLine({ field, text }: CheckLineInput): readonly string[] {
  const isBlank = text.trim() === '';
  const hasBreak = LINE_BREAK.test(text);
  const isLong = text.length > MAX_DESCRIPTION_CHARS;

  return [
    ...listIf({ isProblem: isBlank, problem: `${field} is empty` }),
    ...listIf({ isProblem: hasBreak, problem: `${field} must be one line` }),
    ...listIf({ isProblem: isLong, problem: `${field} is longer than 1024 characters` }),
  ];
}

function checkName({ name, takenNames }: CheckNameInput): readonly string[] {
  const isKebab = NAME.test(name) && name.length <= MAX_NAME_CHARS;
  const isTaken = takenNames.has(name) || RESERVED_NAMES.has(name);

  return [
    ...listIf({ isProblem: !isKebab, problem: `name ${name} must be lower-case kebab of at most 64 characters, such as money-rounding` }),
    ...listIf({ isProblem: isTaken, problem: `name ${name} is taken: pick another` }),
  ];
}

/** Returns every problem of the header, or none. A piece the survey sorted keeps its kind. */
export function checkHeader({ answer, kind, takenNames }: CheckHeaderInput): readonly string[] {
  const sorted = Option.getOrElse(kind, () => answer.kind);
  const isOtherKind = sorted !== answer.kind;
  const names = checkName({ name: answer.name, takenNames });
  const title = checkLine({ field: 'title', text: answer.title });
  const description = checkLine({ field: 'description', text: answer.description });
  const kinds = listIf({ isProblem: isOtherKind, problem: `this piece was sorted as ${sorted}, so kind must be ${sorted}` });

  return [...names, ...title, ...description, ...kinds];
}
