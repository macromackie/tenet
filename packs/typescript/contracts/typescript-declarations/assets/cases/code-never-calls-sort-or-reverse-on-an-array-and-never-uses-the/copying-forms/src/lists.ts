export function ranked(scores: readonly number[]): readonly number[] {
  return scores.toSorted((left, right) => right - left);
}

export function newest(entries: readonly string[]): readonly string[] {
  return entries.toReversed();
}

export function withoutDebug(options: { readonly debug?: boolean; readonly name: string }) {
  const { debug, ...rest } = options;

  return { debug: debug === true, rest };
}
