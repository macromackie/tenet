/** Creates a `Draw` context from a `Terminal` configuration and `SourceLines` provider. */
import type { SourceLines, Terminal } from '../../model/index.mts';
import { createPaint } from '../paint/index.mts';
import type { Draw } from './types.mts';

/** Input of `createDraw`. */
type CreateDrawInput = { readonly sources: SourceLines; readonly terminal: Terminal };

/** Builds the `Draw` context used by terminal and Markdown card renderers. */
export function createDraw({ sources, terminal }: CreateDrawInput): Draw {
  const useColor = terminal.isTerminal && terminal.isColorAllowed;

  return {
    paint: createPaint({ useColor, useUnicode: terminal.isUtf8 }),
    sources,
    width: terminal.width,
  };
}
