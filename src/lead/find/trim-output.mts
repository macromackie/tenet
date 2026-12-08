/** How many characters of a check's or a suite's output are kept, from the end. */
const OUTPUT_TAIL_CHARS = 4_000;

/** Input of `trimOutput`. */
type TrimOutputInput = { readonly text: string };

/** Keeps the last characters of a command's output, so a prompt stays small and the end of a failure stays visible. */
export function trimOutput({ text }: TrimOutputInput): string {
  return text.slice(-OUTPUT_TAIL_CHARS);
}
