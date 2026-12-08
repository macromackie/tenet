/** Rendering JSON with 2-space indentation, recursively sorted keys, and a trailing newline. */

/** Input of `renderSortedJson`. */
type RenderSortedJsonInput = Readonly<{ value: unknown }>;

type FormatValueInput = Readonly<{ depth: number; value: unknown }>;
type RenderChild = (input: FormatValueInput) => string;
type FormatArrayInput = Readonly<{ depth: number; items: readonly unknown[]; renderChild: RenderChild }>;
type FormatObjectInput = Readonly<{ depth: number; object: object; renderChild: RenderChild }>;
type BuildIndentInput = Readonly<{ depth: number }>;

const INDENT_SPACES = 2;

function buildIndent({ depth }: BuildIndentInput): string {
  return ' '.repeat(depth * INDENT_SPACES);
}

function formatArray({ depth, items, renderChild }: FormatArrayInput): string {
  if (items.length === 0) {
    return '[]';
  }

  const innerIndent = buildIndent({ depth: depth + 1 });
  const outerIndent = buildIndent({ depth });

  const lines = items.map((item) => {
    const rendered = renderChild({ depth: depth + 1, value: item });

    return `${innerIndent}${rendered}`;
  });

  return `[\n${lines.join(',\n')}\n${outerIndent}]`;
}

function formatObject({ depth, object, renderChild }: FormatObjectInput): string {
  const entries = Object.entries(object).filter((entry) => entry[1] !== undefined);

  if (entries.length === 0) {
    return '{}';
  }

  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const sorted = entries.toSorted((left, right) => {
    if (left[0] < right[0]) {
      return -1;
    }

    if (left[0] > right[0]) {
      return 1;
    }

    return 0;
  });

  const innerIndent = buildIndent({ depth: depth + 1 });
  const outerIndent = buildIndent({ depth });

  const lines = sorted.map((entry) => {
    const key = JSON.stringify(entry[0]);
    const rendered = renderChild({ depth: depth + 1, value: entry[1] });

    return `${innerIndent}${key}: ${rendered}`;
  });

  return `{\n${lines.join(',\n')}\n${outerIndent}}`;
}

function formatValue({ depth, value }: FormatValueInput): string {
  if (value === null || typeof value !== 'object') {
    const primitive = JSON.stringify(value);

    if (typeof primitive === 'string') {
      return primitive;
    }

    return 'null';
  }

  if (Array.isArray(value)) {
    return formatArray({ depth, items: value, renderChild: formatValue });
  }

  return formatObject({ depth, object: value, renderChild: formatValue });
}

/** Renders `value` as deterministic 2-space pretty JSON with sorted keys and a trailing newline. */
export function renderSortedJson({ value }: RenderSortedJsonInput): string {
  const rendered = formatValue({ depth: 0, value });

  return `${rendered}\n`;
}
