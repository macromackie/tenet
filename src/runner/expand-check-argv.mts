/** Input of placeholder expansion. `assets` and `scope` are paths inside the sandbox. */
type ExpandCheckArgvInput = Readonly<{ argv: readonly string[]; assets: string; scope: string }>;

/** Replace every `{assets}` and `{scope}` in a check's arguments, also inside a longer argument. */
export function expandCheckArgv({ argv, assets, scope }: ExpandCheckArgvInput): readonly string[] {
  return argv.map((value) => value.replaceAll('{assets}', assets).replaceAll('{scope}', scope));
}
