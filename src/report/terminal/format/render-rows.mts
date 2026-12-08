/** Renders multiple lines under one card row name, placing the name on the first line only. */
import { renderRow } from './render-row.mts';
import type { Draw } from './types.mts';

type PickRowLabelInput = { readonly index: number; readonly name: string };

/** Input of `renderRows`. */
type RenderRowsInput = {
  readonly draw: Draw;
  readonly name: string;
  readonly values: readonly string[];
};

function pickRowLabel({ index, name }: PickRowLabelInput): string {
  if (index === 0) {
    return name;
  }

  return '';
}

/** Formats each entry in `values` as a card row, printing `name` only on the first row. */
export function renderRows({ draw, name, values }: RenderRowsInput): readonly string[] {
  const rows: string[] = [];

  for (const [index, value] of values.entries()) {
    const label = pickRowLabel({ index, name });
    const row = renderRow({ draw, name: label, value });

    rows.push(row);
  }

  return rows;
}
