/** Shows one file in a prompt. */

import type { ShownFile } from './types.mts';

/** Input of `showFile`. */
type ShowFileInput = { readonly file: ShownFile };

/** Shows one file between two marker lines, so its content cannot be mistaken for the message. */
export function showFile({ file }: ShowFileInput): string {
  return `----- file ${file.path} (${String(file.bytes)} bytes) -----\n${file.text}\n----- end of ${file.path} -----`;
}
