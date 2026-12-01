export type Options = { readonly retries?: number; readonly quiet?: boolean; readonly silent?: boolean };

export function readOptions(options: Options) {
  const retries = options.retries === undefined ? 3 : options.retries;
  const muted = options.quiet === true || options.silent === true;

  return { muted, retries };
}
