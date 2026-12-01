/** @typedef {{ readonly offset: number, readonly text: string }} LocateOffsetInput */

/** The line starts of the text located last, since a check locates many offsets in one text. */
let last = { starts: [0], text: '' };

/**
 * The 1-based line and column of an offset in a text.
 * @param {LocateOffsetInput} input The text and the offset.
 * @returns {{ column: number, line: number }} The position.
 */
export function locateOffset({ offset, text }) {
  if (last.text !== text) {
    const starts = [0];

    for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
      starts.push(index + 1);
    }

    last = { starts, text };
  }

  const { starts } = last;
  let low = 0;
  let high = starts.length - 1;

  while (low < high) {
    const middle = (low + high + 1) >> 1;

    if ((starts[middle] ?? 0) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return { column: offset - (starts[low] ?? 0) + 1, line: low + 1 };
}
