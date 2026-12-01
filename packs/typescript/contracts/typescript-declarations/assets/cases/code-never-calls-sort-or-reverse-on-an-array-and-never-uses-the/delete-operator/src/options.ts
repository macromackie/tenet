export function withoutDebug(options: { debug?: boolean; name: string }): { name: string } {
  delete options.debug;

  return options;
}
