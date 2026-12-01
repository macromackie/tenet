import { OUTPUT_TAIL_CHARS } from './constants.mts';

/** Input of `trimOutput`. */
type TrimOutputInput = { readonly text: string };

/** Keeps the last characters of a command's output, so a prompt stays small and the end of a failure stays visible. */
export function trimOutput({ text }: TrimOutputInput): string {
  return text.slice(-OUTPUT_TAIL_CHARS);
}
