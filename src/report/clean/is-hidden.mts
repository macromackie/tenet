/** Checks whether a Unicode character is a bidirectional override or disallowed control character. */
import { BIDI_CONTROLS, CONTROL_PATTERN, KEPT_CONTROLS } from './constants.mts';

/** Input of `isHidden`. */
type IsHiddenInput = { readonly character: string };

/** Reports whether `character` is a bidirectional override or a control character other than tab, LF, or CR. */
export function isHidden({ character }: IsHiddenInput): boolean {
  return BIDI_CONTROLS.has(character) || (CONTROL_PATTERN.test(character) && !KEPT_CONTROLS.has(character));
}
