/** @typedef {{ readonly offset: number, readonly text: string }} LocateOffsetInput */

/**
 * The 1-based line and column of an offset in a text.
 * @param {LocateOffsetInput} input The text and the offset.
 * @returns {{ column: number, line: number }} The position.
 */
export function locateOffset({ offset, text }) {
  const before = text.slice(0, offset);
  const lineStart = before.lastIndexOf('\n') + 1;

  return { column: offset - lineStart + 1, line: before.split('\n').length };
}
