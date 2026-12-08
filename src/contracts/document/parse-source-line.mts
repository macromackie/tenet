/** Parsing a clause's source line (`Stated by ... on ...`, `Derived from ...`, `Observed.`, `Pack.`). */
import { Option } from 'effect';
import type { Source } from '../vocabulary/index.mts';

/** Input of `parseSourceLine`. */
type ParseSourceLineInput = Readonly<{ line: string }>;

type BodyInput = Readonly<{ body: string }>;
type TextInput = Readonly<{ text: string }>;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/v;

function parseStated({ body }: BodyInput): Option.Option<Source> {
  const separator = body.lastIndexOf(' on ');

  if (separator === -1) {
    return Option.none();
  }

  const by = body.slice(0, separator).trim();
  const on = body.slice(separator + ' on '.length);

  if (by.length === 0 || !DATE_PATTERN.test(on)) {
    return Option.none();
  }

  return Option.some({ by, on, type: 'stated' });
}

function parsePrefixedSource({ text }: TextInput): Option.Option<Source> {
  if (text.startsWith('Derived from ')) {
    const evidence = text.slice('Derived from '.length).trim();

    if (evidence.length === 0) {
      return Option.none();
    }

    return Option.some({ from: evidence, type: 'derived' });
  }

  if (text.startsWith('Stated by ')) {
    const body = text.slice('Stated by '.length);

    return parseStated({ body });
  }

  return Option.none();
}

/** Reads a clause's source line, or returns `Option.none()` when the line names no source. */
export function parseSourceLine({ line }: ParseSourceLineInput): Option.Option<Source> {
  const trimmed = line.trim();

  if (!trimmed.endsWith('.')) {
    return Option.none();
  }

  const text = trimmed.slice(0, -1);

  if (text === 'Pack') {
    return Option.some({ type: 'pack' });
  }

  if (text === 'Observed') {
    return Option.some({ type: 'observed' });
  }

  return parsePrefixedSource({ text });
}
