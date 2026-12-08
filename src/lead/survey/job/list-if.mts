/** Lists one problem when its condition holds. */

/** Input of `listIf`. */
type ListIfInput = { readonly isProblem: boolean; readonly problem: string };

/** Returns the problem alone when the condition holds, and nothing otherwise. */
export function listIf({ isProblem, problem }: ListIfInput): readonly string[] {
  if (isProblem) {
    return [problem];
  }

  return [];
}
