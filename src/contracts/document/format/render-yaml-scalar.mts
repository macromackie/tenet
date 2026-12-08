/** Rendering a YAML scalar plainly when safe, or double-quoted otherwise. */

/** Input of `renderYamlScalar`. */
type RenderYamlScalarInput = Readonly<{ value: string }>;

const RESERVED_WORDS: ReadonlySet<string> = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', '~']);
const ALPHANUMERIC_OPENER = /^[A-Za-z0-9]/v;
const EXTRA_OPENERS: ReadonlySet<string> = new Set(['_', '.', '/', '(', '$']);
const CONTROL_CHARACTER = /\p{Cc}/v;
const NUMBER_LIKE = /^[0-9.\-+]+$/v;

function hasPlainOpener({ value }: RenderYamlScalarInput): boolean {
  const first = value[0];

  if (first === undefined) {
    return false;
  }

  return ALPHANUMERIC_OPENER.test(first) || EXTRA_OPENERS.has(first);
}

function isPlainYamlScalar({ value }: RenderYamlScalarInput): boolean {
  if (!hasPlainOpener({ value })) {
    return false;
  }

  if (value.includes(': ') || value.includes(' #')) {
    return false;
  }

  if (value.endsWith(':') || value.endsWith(' ')) {
    return false;
  }

  const lower = value.toLowerCase();

  if (CONTROL_CHARACTER.test(value) || RESERVED_WORDS.has(lower)) {
    return false;
  }

  return !NUMBER_LIKE.test(value);
}

/** Renders `value` as a plain YAML scalar when it reads back unchanged, else double-quoted JSON string. */
export function renderYamlScalar({ value }: RenderYamlScalarInput): string {
  if (isPlainYamlScalar({ value })) {
    return value;
  }

  return JSON.stringify(value);
}
